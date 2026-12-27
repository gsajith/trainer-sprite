import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken, browserKey, VISITOR_COOKIE } from "@/lib/access";
import { setQuery } from "@/lib/match-store";
import { checkedPhoto } from "@/lib/photo";
import { endRun, newestRun } from "@/lib/runs";
import { MAX_PHOTO_BYTES } from "@/lib/sprite-api";
import { GET, POST } from "./route";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
}));

// What the route leaves for after its reply. A drawing runs when a test says so, and counts as paid once it does.
let drawings: (() => Promise<void>)[] = [];
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => drawings.push(work) }));
const drawAll = () => Promise.all(drawings.splice(0).map((work) => work()));
const paid = () => log.mock.calls.filter(([line]) => String(line).startsWith("sprite:")).length;

const db = new PGlite();
const network = vi.fn<typeof fetch>();
const log = vi.spyOn(console, "log").mockImplementation(() => {});
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
const photo = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#875" } }).jpeg().toBuffer();

const post = (body: BodyInit = new Uint8Array(photo), headers: Record<string, string> = {}) =>
  POST(new Request("http://site/api/sprite", {
    method: "POST", body, headers: { "x-forwarded-for": "203.0.113.1", host: "site", origin: "http://site", "x-run": randomUUID(), ...headers },
  }));
const start = async (...args: Parameters<typeof post>) => (await post(...args)).json();
const look = async (run: string) => (await GET(new Request(`http://site/api/sprite?run=${run}`))).json();
/** Starts a drawing, lets it finish and gives what the page then sees. */
const draw = async (...args: Parameters<typeof post>) => {
  const { run } = await start(...args);
  await drawAll();
  return look(run);
};
const AGAIN = { "x-again": "1" };
const SECRET = "a value for tests, longer than 32 characters";
const newBrowser = () => jar.set(VISITOR_COOKIE, randomUUID());
const other = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#123" } }).jpeg().toBuffer();
const used = async () => (await db.query<{ used: number }>("select used from match_limits where key = 'sprite:everyone'")).rows[0]?.used ?? 0;

beforeEach(async () => {
  await db.exec(`drop table if exists reference_sprites, match_limits, drawing_pictures, sprite_runs; ${readFileSync("db/match.sql", "utf8")}`);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubEnv("TYPESAFE_API_KEY", "the-secret-key");
  vi.stubEnv("MATCH_ACCESS_CODE", "open-sesame");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("AI_GATEWAY_TOKEN", "");
  vi.stubEnv("SPRITE_FAKE", "1");
  vi.stubEnv("PHOTO_FINGERPRINT_SECRET", SECRET);
  vi.stubGlobal("fetch", network);
  network.mockClear();
  log.mockClear();
  consoleError.mockClear();
  jar.clear();
  jar.set(ACCESS_COOKIE, accessToken());
  newBrowser();
  drawings = [];
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled(); // no test here pays for anything
  vi.unstubAllEnvs();
});

test("a photo gives a sprite and its scaled copy, and the log says what it cost", async () => {
  const run = randomUUID();
  expect(await start(undefined, { "x-run": run })).toEqual({ run, state: "running" });
  await drawAll();
  const { sprite, scaled, ...rest } = await look(run);
  expect(rest).toEqual({ run, state: "done" });
  for (const [url, side] of [[sprite, 80], [scaled, 1024]])
    expect(await sharp(Buffer.from(url.replace("data:image/png;base64,", ""), "base64")).metadata()).toMatchObject({ format: "png", width: side, height: side });
  expect(log.mock.calls).toEqual([["sprite: made, $0.0000"]]);
});

test.each(["no-person", "several-people", "refused", "failed"])("%s reaches the page", async (problem) => {
  vi.stubEnv("SPRITE_FAKE", problem);
  expect(await draw()).toEqual({ run: expect.any(String), state: "failed", error: problem });
});

test("a run records its kind and what it cost, a failed one too, and no cost while it runs", async () => {
  const saved = async () => (await db.query("select kind, cost from sprite_runs order by started desc limit 1")).rows[0];
  await start();
  expect(await saved()).toEqual({ kind: "front", cost: null });
  await endRun((await start()).run, { problem: "refused", cost: 0.0706 }, "unused");
  expect(await saved()).toEqual({ kind: "front", cost: "0.0706" });
  await endRun((await start()).run, { sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost: 0.0755 }, "unused");
  expect(await saved()).toEqual({ kind: "front", cost: "0.0755" });
});

test("a reload while a drawing runs finds the run and then its sprite, paid once", async () => {
  const { run } = await start();
  const visitor = browserKey(jar.get(VISITOR_COOKIE)!);
  expect(await newestRun(visitor)).toEqual({ run, state: "running" });
  await drawAll();
  expect(await newestRun(visitor)).toMatchObject({ run, state: "done", sprite: expect.stringMatching(/^data:image\/png;base64,[\w+/=]+$/) });
  expect(paid()).toBe(1);
});

test("a second start while one runs joins it, whatever its photo or id", async () => {
  const { run } = await start();
  const more = await Promise.all([start(), start(new Uint8Array(other)), start(undefined, { "x-run": run })]);
  expect(more).toEqual(Array(3).fill({ run, state: "running" }));
  await drawAll();
  expect([paid(), await used()]).toEqual([1, 1]);
});

test("starts at the same moment make one drawing", async () => {
  const runs = await Promise.all(Array.from({ length: 12 }, () => start().then(({ run }) => run)));
  expect(new Set(runs).size).toBe(1);
  expect([drawings.length, await used()]).toEqual([1, 1]);
});

test("a repeated request gets its own run's answer, even a failure", async () => {
  vi.stubEnv("SPRITE_FAKE", "refused");
  const { run } = await draw();
  expect(await start(undefined, { "x-run": run })).toEqual({ run, state: "failed", error: "refused" });
  expect(drawings).toHaveLength(0);
});

test("a run id that another browser used gets nothing of theirs", async () => {
  const { run } = await draw();
  newBrowser();
  expect(await start(undefined, { "x-run": run })).toEqual({ error: "failed" });
  expect(drawings).toHaveLength(0);
});

test("a drawing whose server died counts as failed after six minutes, and the next one may start", async () => {
  const { run } = await start();
  await db.query("update sprite_runs set started = now() - interval '5 minutes'");
  expect(await look(run)).toEqual({ run, state: "running" });
  await db.query("update sprite_runs set started = now() - interval '7 minutes'");
  expect(await look(run)).toEqual({ run, state: "failed", error: "failed" });
  expect((await start()).run).not.toBe(run);
  expect(drawings).toHaveLength(2);
});

test("a sprite survives a database that doesn't answer at first", async () => {
  const { run } = await start();
  let down = 1;
  setQuery(async (text, values) => {
    if (down-- > 0) throw new Error("no answer");
    return (await db.query<Record<string, unknown>>(text, values)).rows;
  });
  await drawAll();
  expect(await look(run)).toMatchObject({ state: "done" });
});

test("the same photo twice gives the saved sprite, paid and counted once", async () => {
  const first = await draw();
  expect(await start()).toEqual(first);
  expect(await start(new Uint8Array(other))).toMatchObject({ state: "running" });
  expect(drawings).toHaveLength(1); // the other photo's
  expect(await used()).toBe(2);
});

test("draw again makes a new sprite, which counts, and a repeat then gives the newest", async () => {
  const first = await draw();
  const second = await draw(undefined, AGAIN);
  expect(second.run).not.toBe(first.run);
  expect([paid(), await used()]).toEqual([2, 2]);
  expect(await start()).toEqual(second);
  await db.query("update match_limits set used = 10 where key <> 'sprite:everyone'");
  expect((await post(undefined, AGAIN)).status).toBe(429);
});

test("draw again joins a running drawing too", async () => {
  const { run } = await start();
  expect(await start(undefined, AGAIN)).toEqual({ run, state: "running" });
  expect(drawings).toHaveLength(1);
});

test("a repeat that starts as the first drawing ends isn't drawn again", async () => {
  const first = await start();
  // The drawing ends after the repeat has looked for a saved sprite and before it starts its own.
  let looked = false;
  setQuery(async (text, values) => {
    if (looked && text.startsWith("insert into sprite_runs")) {
      looked = false;
      await drawAll();
    }
    if (text.includes("fingerprint = ")) looked = true;
    return (await db.query<Record<string, unknown>>(text, values)).rows;
  });
  expect(await start()).toMatchObject({ run: first.run, state: "done" });
  expect(drawings).toHaveLength(0);
  expect((await db.query("select * from sprite_runs")).rows).toHaveLength(1);
});

test("a failed drawing or an expired sprite isn't reused", async () => {
  vi.stubEnv("SPRITE_FAKE", "failed");
  await draw();
  vi.stubEnv("SPRITE_FAKE", "1");
  await draw();
  await db.query("update sprite_runs set started = now() - interval '31 days'");
  await draw();
  expect(paid()).toBe(3);
});

test("another browser with the same photo gets its own drawing, and the two fingerprints don't match", async () => {
  await draw();
  newBrowser();
  await draw();
  expect(paid()).toBe(2);
  const { rows } = await db.query<{ fingerprint: string }>("select distinct fingerprint from sprite_runs");
  expect(rows).toEqual([{ fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) }, { fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) }]);
});

test("the fingerprint needs the secret: another one doesn't know the photo, and without one there are no sprites", async () => {
  await draw();
  vi.stubEnv("PHOTO_FINGERPRINT_SECRET", `${SECRET}, changed`);
  await draw();
  expect(paid()).toBe(2);
  for (const secret of ["", "short"]) {
    vi.stubEnv("PHOTO_FINGERPRINT_SECRET", secret);
    expect((await post()).status).toBe(503);
  }
});

test("a sprite goes after 30 days and a failure after a day", async () => {
  const { run } = await draw();
  await db.query("update sprite_runs set started = now() - interval '29 days'");
  expect(await look(run)).toMatchObject({ state: "done" });
  await db.query("update sprite_runs set started = now() - interval '31 days'");
  expect(await look(run)).toEqual({ error: "failed" });
  vi.stubEnv("SPRITE_FAKE", "failed");
  await draw();
  await db.query("update sprite_runs set started = now() - interval '25 hours' where problem is not null");
  newBrowser();
  const next = await start(); // every start deletes what is past its time, for when the daily job fails
  expect((await db.query("select id from sprite_runs")).rows).toEqual([{ id: next.run }]);
});

test("without a provider key it says so, and nothing is called or counted", async () => {
  vi.stubEnv("SPRITE_FAKE", "");
  const response = await post();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "unavailable" });
  expect(await used()).toBe(0);
});

test("without the access code nothing is started, counted or shown", async () => {
  const { run } = await draw();
  jar.set(ACCESS_COOKIE, "open-sesame");
  expect((await post()).status).toBe(401);
  expect(await look(run)).toEqual({ error: "locked" });
  expect(await used()).toBe(1);
});

test("a request without a browser cookie or a run id is refused before it counts", async () => {
  expect((await post(undefined, { "x-run": "1" })).status).toBe(400);
  expect((await GET(new Request("http://site/api/sprite?run=1"))).status).toBe(404);
  jar.delete(VISITOR_COOKIE);
  expect((await post()).status).toBe(401);
  expect(await used()).toBe(0);
});

test("another page is refused before anything is counted", async () => {
  for (const origin of ["http://evil.example", "http://site:8080", "null", ""]) expect((await post(undefined, { origin })).status).toBe(403);
  expect(await used()).toBe(0);
});

test("files that are too large or no photo are refused before they count", async () => {
  expect((await post(new Uint8Array(MAX_PHOTO_BYTES + 1))).status).toBe(413);
  expect((await post("<svg/>")).status).toBe(415);
  expect(await used()).toBe(0);
});

test("browsers at one address share its limit, a refused start leaves no run, and others still get a sprite", async () => {
  const statuses = [];
  for (let i = 0; i < 12; i++) {
    newBrowser();
    statuses.push((await post()).status);
  }
  expect(statuses).toEqual([...Array(10).fill(202), 429, 429]);
  expect(await newestRun(browserKey(jar.get(VISITOR_COOKIE)!))).toBeUndefined();
  newBrowser();
  expect((await post(undefined, { "x-forwarded-for": "203.0.113.2" })).status).toBe(202);
});

test("everyone together has a daily limit", async () => {
  await db.query("insert into match_limits values ('sprite:everyone', now(), 25)");
  expect((await post()).status).toBe(429);
  expect(drawings).toHaveLength(0);
});

test("the photo is neither stored nor logged", async () => {
  await draw();
  vi.stubEnv("SPRITE_FAKE", "failed");
  await draw(new Uint8Array(other));
  const tables = await Promise.all(["match_limits", "reference_sprites", "drawing_pictures", "sprite_runs"].map((name) => db.query<Record<string, unknown>>(`select * from ${name}`)));
  expect(tables.slice(1, 3).flatMap(({ rows }) => rows)).toEqual([]);
  // One row for the visitor and one for everyone: a hash, a time and a count.
  expect(tables[0].rows).toEqual(["everyone", "[0-9a-f]{64}"].map((who) => ({ key: expect.stringMatching(new RegExp(`^sprite:${who}$`)), since: expect.any(Date), used: 2 })).reverse());
  // A run holds what is listed here, so a new column has to be looked at.
  const row = { id: expect.any(String), visitor: expect.stringMatching(/^[0-9a-f]{64}$/), started: expect.any(Date), problem: null, sprite: null, scaled: null, fingerprint: null, kind: "front", cost: "0" };
  expect(tables[3].rows).toEqual([
    { ...row, sprite: expect.any(Uint8Array), scaled: expect.any(Uint8Array), fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) },
    { ...row, problem: "failed" },
  ]);
  // Neither the photo as sent nor its checked copy can be confirmed by hashing the file.
  const { fingerprint, visitor } = tables[3].rows[0];
  for (const file of [photo, (await checkedPhoto(photo))!])
    for (const hash of ["md5", "sha1", "sha256", "sha512"]) expect([fingerprint, visitor]).not.toContain(createHash(hash).update(file).digest("hex"));
  expect([...log.mock.calls, ...consoleError.mock.calls].flat()).toEqual(["sprite: made, $0.0000", "sprite: failed, $0.0000"]);
});
