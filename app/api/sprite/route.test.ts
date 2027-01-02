import { createHash, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { browserKey, VISITOR_COOKIE } from "@/lib/access";
import { ABOUT, CHECK_QUESTIONS, GROUP_CHECK_QUESTIONS } from "@/lib/check-questions";
import { setQuery } from "@/lib/match-store";
import { creditBalance } from "@/lib/credits";
import { guestCookie, keyOfGuest, newGuestValue } from "@/lib/guest";
import { checkedPhoto } from "@/lib/photo";
import { FLAWS } from "@/lib/photo-check";
import { deleteExpired, deleteOwnSprite, endRun, findSprite, hasFreeSprite, ownSprites, usedFreeSprite } from "@/lib/runs";
import { MAX_PHOTO_BYTES } from "@/lib/sprite-api";
import { SCHEMA } from "@/lib/test-schema";
import { GET as getPicture } from "./[run]/route";
import { GET, POST } from "./route";

const jar = new Map<string, string>();
let keepsCookies = true;
vi.mock("next/headers", () => ({
  cookies: async () => {
    const sent = new Map(jar); // as this request sent them, whatever a request at the same moment sends
    return { get: (name: string) => (sent.has(name) ? { value: sent.get(name) } : undefined), set: (name: string, value: string) => void (keepsCookies && jar.set(name, value)) };
  },
}));

/** The id of the signed-in member, or null for a guest. */
let signedIn: string | null = null;
vi.mock("@/lib/auth/auth", () => ({ member: async () => signedIn && { id: signedIn, email: "" } }));

/** The photos that went to the generator, and how many people it heard each is about. */
const drawnFrom: Buffer[] = [];
const drawnPeople: string[] = [];
vi.mock("@/lib/sprite-generator", async (original) => {
  const real = await original<typeof import("@/lib/sprite-generator")>();
  const siteGenerator = () => {
    const generate = real.siteGenerator();
    return generate && ((...asked: Parameters<typeof generate>) => (drawnFrom.push(asked[0]), drawnPeople.push(asked[2]), generate(...asked)));
  };
  return { ...real, siteGenerator };
});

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

// Every request comes from an address of its own, unless a test gives one, so that each may have its free sprite.
// A browser has one too, so a test that draws more in one browser calls forgetBrowser in between.
let addresses = 0;
const HOME = { "x-forwarded-for": "203.0.113.1" };
const ELSEWHERE = { "x-forwarded-for": "203.0.113.2" };
const post = (body: BodyInit = new Uint8Array(photo), headers: Record<string, string> = {}) =>
  POST(new Request("http://site/api/sprite", {
    method: "POST", body, headers: { "x-forwarded-for": `198.51.100.${++addresses}`, host: "site", origin: "http://site", "x-run": randomUUID(), ...headers },
  }));
/** What a start answers, without the signed answer of the photo's check and the person's place when it draws. */
const start = async (...args: Parameters<typeof post>) => {
  const { checked, person, ...reply } = await (await post(...args)).json();
  return "error" in reply ? { ...reply, ...(person && { person }), ...(checked && { checked }) } : reply;
};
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
/** Lets this browser have a free sprite again and keeps its runs. */
const forgetBrowser = () => db.query("update sprite_runs set free_browser = null");
const other = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#123" } }).jpeg().toBuffer();
/** What free sprites cost today, or are still held to cost, in dollars. */
const spent = async () => Number((await db.query<{ usd: string }>("select sum(usd) as usd from free_spend")).rows[0].usd);
const runs = async () => (await db.query("select * from sprite_runs")).rows.length;
/** Ends the running drawing with this cost, as if it had cost that much. */
const end = (run: string, cost: number, problem?: "refused") =>
  endRun(run, problem ? { problem, cost } : { sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost }, "unused");

beforeEach(async () => {
  await db.exec(SCHEMA);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubEnv("TYPESAFE_API_KEY", "the-secret-key");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("AI_GATEWAY_TOKEN", "");
  vi.stubEnv("SPRITE_FAKE", "1");
  vi.stubEnv("CHECK_FAKE", "");
  vi.stubEnv("PHOTO_FINGERPRINT_SECRET", SECRET);
  vi.stubGlobal("fetch", network);
  network.mockClear();
  log.mockClear();
  consoleError.mockClear();
  jar.clear();
  newBrowser();
  drawings = [];
  drawnPeople.length = 0;
  addresses = 0;
  signedIn = null;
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
  expect(rest).toEqual({ run, state: "done", until: expect.stringMatching(/^[A-Z][a-z]+ \d+, \d{4}$/) });
  for (const [url, side] of [[sprite, 80], [scaled, 1024]])
    expect(await sharp(Buffer.from(url.replace("data:image/png;base64,", ""), "base64")).metadata()).toMatchObject({ format: "png", width: side, height: side });
  expect(log.mock.calls).toEqual([["check: fine"], ["sprite: made, $0.0000"]]);
});

test.each(["refused", "failed"])("%s reaches the page", async (problem) => {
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
  expect(await ownSprites(visitor)).toEqual([{ run, minutes: expect.any(Number) }]);
  await drawAll();
  expect(await ownSprites(visitor)).toEqual([{ run, size: { width: 80, height: 80 }, minutes: expect.any(Number) }]);
  expect(await look(run)).toMatchObject({ state: "done", sprite: expect.stringMatching(/^data:image\/png;base64,[\w+/=]+$/) });
  expect(paid()).toBe(1);
});

test("a second start of a photo that is drawn joins it, and so does a repeated request", async () => {
  const { run } = await start();
  const more = await Promise.all([start(), start(undefined, { "x-run": run })]);
  expect(more).toEqual(Array(2).fill({ run, state: "running" }));
  await drawAll();
  expect([paid(), await runs()]).toEqual([1, 1]);
});

test.each([["two coins", false, 0], ["the free sprite and a coin", true, 1]])("two photos of one browser are drawn at the same time, for %s", async (_, free, coins) => {
  await buyer(2);
  if (free) await forgetBrowser();
  const photos = await Promise.all(["#456", "#789"].map((background) => sharp({ create: { width: 300, height: 400, channels: 3, background } }).jpeg().toBuffer().then((jpeg) => new Uint8Array(jpeg))));
  const both = await Promise.all(photos.map((one) => start(one, AGAIN)));
  expect(both).toMatchObject(Array(2).fill({ state: "running" }));
  expect(both[0].run).not.toBe(both[1].run);
  expect(await creditBalance("ada")).toBe(coins);
  expect(await Promise.all(photos.map((one) => start(one)))).toEqual(both); // after a reload the photo finds its own
  await drawAll();
  for (const [i, one] of photos.entries()) expect(await start(one)).toMatchObject({ run: both[i].run, state: "done" });
});

test("a failed drawing leaves no code of its photo behind, nor one whose server died", async () => {
  await end((await start()).run, 0.01, "refused");
  await start(new Uint8Array(other));
  await db.query("update sprite_runs set started = now() - interval '7 minutes'");
  await deleteExpired();
  expect((await db.query("select fingerprint from sprite_runs")).rows).toEqual([{ fingerprint: null }, { fingerprint: null }]);
});

test("starts at the same moment make one drawing", async () => {
  const started = await Promise.all(Array.from({ length: 20 }, () => start().then(({ run }) => run)));
  expect(new Set(started).size).toBe(1);
  expect([drawings.length, await runs()]).toEqual([1, 1]);
});

test("a repeated request gets its own run's answer, even a failure", async () => {
  vi.stubEnv("SPRITE_FAKE", "refused");
  const { run } = await draw();
  expect(await start(undefined, { "x-run": run })).toEqual({ run, state: "failed", error: "refused" });
  expect(drawings).toHaveLength(0);
});

test("only the browser that used its own free sprite counts as having used it", async () => {
  const used = () => usedFreeSprite(browserKey(jar.get(VISITOR_COOKIE)!));
  expect(await used()).toBe(false);
  await end((await start(undefined, HOME)).run, 0.01, "refused");
  expect(await used()).toBe(false); // what failed can be tried again
  await start(undefined, HOME);
  expect(await used()).toBe(true);
  newBrowser(); // at the same address
  expect(await used()).toBe(false);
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
  await forgetBrowser();
  expect(await start(new Uint8Array(other))).toMatchObject({ state: "running" });
  expect(drawings).toHaveLength(1); // the other photo's
});

test("draw again makes a new sprite, and a repeat then gives the newest", async () => {
  const first = await draw();
  await forgetBrowser();
  const second = await draw(undefined, AGAIN);
  expect(second.run).not.toBe(first.run);
  expect(paid()).toBe(2);
  expect(await start()).toEqual(second);
});

test("draw again joins a running drawing too", async () => {
  const { run } = await start();
  expect(await start(undefined, AGAIN)).toEqual({ run, state: "running" });
  expect(drawings).toHaveLength(1);
});

test.each([["the same address", HOME], ["another address", {}]])("a repeat from %s that starts as the first drawing ends isn't drawn again", async (_, headers) => {
  const first = await start(undefined, HOME);
  // The drawing ends after the repeat has looked for a saved sprite and before it starts its own.
  let looked = false;
  setQuery(async (text, values) => {
    if (looked) {
      looked = false;
      await drawAll();
    }
    if (text.includes("fingerprint = ")) looked = true;
    return (await db.query<Record<string, unknown>>(text, values)).rows;
  });
  expect(await start(undefined, headers)).toMatchObject({ run: first.run, state: "done" });
  expect(drawings).toHaveLength(0);
  expect((await db.query("select * from sprite_runs")).rows).toHaveLength(1);
});

test("a failed drawing or an expired sprite isn't reused", async () => {
  vi.stubEnv("SPRITE_FAKE", "failed");
  await draw();
  vi.stubEnv("SPRITE_FAKE", "1");
  await draw();
  await db.query("update sprite_runs set started = now() - interval '31 days'");
  await forgetBrowser();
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
  await forgetBrowser();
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
  expect((await db.query("select id from sprite_runs where sprite is not null or problem is distinct from 'gone'")).rows).toEqual([{ id: next.run }]);
});

test("without a provider key it says so, and nothing is called or counted", async () => {
  vi.stubEnv("SPRITE_FAKE", "");
  const response = await post();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "unavailable" });
  expect(await runs()).toBe(0);
});

test("a sprite's picture is there for whoever knows its run, until it is deleted", async () => {
  const picture = (run: string) => getPicture(new Request("http://site"), { params: Promise.resolve({ run }) });
  const { run } = await start();
  expect((await picture(run)).status).toBe(404); // still being made
  await drawAll();
  const made = await picture(run);
  expect([made.headers.get("content-type"), made.headers.get("cache-control")]).toEqual(["image/png", "private, max-age=600"]);
  expect(`data:image/png;base64,${Buffer.from(await made.arrayBuffer()).toString("base64")}`).toBe((await look(run)).sprite);
  await deleteOwnSprite(run, browserKey(jar.get(VISITOR_COOKIE)!));
  for (const gone of [run, randomUUID(), "1"]) expect((await picture(gone)).status).toBe(404);
});

test("a request without a run id is refused before it counts", async () => {
  expect((await post(undefined, { "x-run": "1" })).status).toBe(400);
  expect((await GET(new Request("http://site/api/sprite?run=1"))).status).toBe(404);
  expect(await runs()).toBe(0);
});

test("a browser whose cookie is gone gets a new one with its sprite", async () => {
  jar.clear();
  const { run } = await draw();
  expect(await ownSprites(browserKey(jar.get(VISITOR_COOKIE)!))).toMatchObject([{ run, size: { width: 80 } }]);
});

test("a browser that blocks cookies gets the free sprite of its address and no more", async () => {
  jar.clear();
  keepsCookies = false;
  try {
    expect(await draw(undefined, HOME)).toMatchObject({ state: "done" });
    for (const body of [photo, other]) expect(await start(new Uint8Array(body), HOME)).toEqual({ error: "free-used" });
    vi.stubEnv("DAILY_BUDGET_USD", "0");
    expect(await start()).toEqual({ error: "too-many" });
    expect([await runs(), drawings.length]).toEqual([1, 0]);
  } finally {
    keepsCookies = true;
  }
});

test("another page is refused before anything is counted", async () => {
  for (const origin of ["http://evil.example", "http://site:8080", "null", ""]) expect((await post(undefined, { origin })).status).toBe(403);
  expect(await runs()).toBe(0);
});

test("files that are too large or no photo are refused before they count", async () => {
  expect((await post(new Uint8Array(MAX_PHOTO_BYTES + 1))).status).toBe(413);
  expect((await post("<svg/>")).status).toBe(415);
  expect(await runs()).toBe(0);
});

test("an address gets one free sprite, whatever the browser, and the next address gets its own", async () => {
  await draw(undefined, HOME);
  for (const next of [() => {}, newBrowser]) {
    next();
    for (const headers of [HOME, { ...HOME, ...AGAIN }]) {
      const refused = await post(new Uint8Array(other), headers);
      expect([refused.status, await refused.json()]).toEqual([403, { error: "free-used" }]);
    }
  }
  expect([paid(), drawings.length, await runs()]).toEqual([1, 0, 1]);
  expect((await post(undefined, { "x-forwarded-for": "203.0.113.2" })).status).toBe(202);
});

test("a browser gets one free sprite, whatever the address", async () => {
  await draw(undefined, HOME);
  const refused = await post(new Uint8Array(other), ELSEWHERE);
  expect([refused.status, await refused.json()]).toEqual([403, { error: "free-used" }]);
  expect([paid(), drawings.length, await runs()]).toEqual([1, 0, 1]);
  newBrowser();
  expect((await post(undefined, ELSEWHERE)).status).toBe(202); // the refusal didn't use up the address
});

test("a failed drawing gives the free sprite back for the browser and the address", async () => {
  vi.stubEnv("SPRITE_FAKE", "refused");
  await draw(undefined, HOME);
  vi.stubEnv("SPRITE_FAKE", "1");
  const browser = jar.get(VISITOR_COOKIE)!;
  newBrowser();
  expect(await draw(undefined, HOME)).toMatchObject({ state: "done" }); // the address, with another browser
  jar.set(VISITOR_COOKIE, browser);
  expect(await draw(undefined, ELSEWHERE)).toMatchObject({ state: "done" }); // the browser, at another address
});

test("other people's failures at an address don't use up the free sprite of the browser that fails next", async () => {
  vi.stubEnv("SPRITE_FAKE", "refused");
  for (let i = 0; i < 5; i++) await draw(undefined, HOME);
  newBrowser();
  await draw(undefined, HOME); // not given back to the address
  expect((await post(undefined, HOME)).status).toBe(403);
  expect((await post(undefined, ELSEWHERE)).status).toBe(202);
});

test("deleting the sprite doesn't give the browser another, until it is forgotten with the address", async () => {
  const { run } = await draw(undefined, HOME);
  await deleteOwnSprite(run, browserKey(jar.get(VISITOR_COOKIE)!));
  expect((await post(undefined, ELSEWHERE)).status).toBe(403);
  await db.query("update sprite_runs set started = now() - interval '86 days'");
  expect((await post(undefined, ELSEWHERE)).status).toBe(202);
  expect((await db.query("select free_browser from sprite_runs where free_browser is not null")).rows).toHaveLength(1); // the new run's
});

test("a member whose browser had its free sprite uses a credit at a new address", async () => {
  await buyer(1);
  expect((await post(undefined, { ...ELSEWHERE, ...AGAIN })).status).toBe(202);
  expect(await creditBalance("ada")).toBe(0);
});

test("twenty browsers at one address at once make one drawing", async () => {
  const statuses = await Promise.all(Array.from({ length: 20 }, () => (newBrowser(), post(undefined, HOME).then(({ status }) => status))));
  expect(statuses.sort()).toEqual([202, ...Array(19).fill(403)]);
  expect([drawings.length, await runs()]).toEqual([1, 1]);
});

test("the free sprite stays used once its sprite is deleted or expired, until the address is forgotten", async () => {
  const { run } = await draw(undefined, HOME);
  await deleteOwnSprite(run, browserKey(jar.get(VISITOR_COOKIE)!));
  expect((await post(undefined, HOME)).status).toBe(403);
  await db.query("update sprite_runs set started = now() - interval '84 days'");
  expect((await post(undefined, HOME)).status).toBe(403);
  await db.query("update sprite_runs set started = now() - interval '86 days'");
  expect((await post(undefined, HOME)).status).toBe(202);
});

test("a failed drawing gives the free sprite back, five times a day", async () => {
  vi.stubEnv("SPRITE_FAKE", "refused");
  for (let i = 0; i < 6; i++) expect(await draw(undefined, HOME)).toMatchObject({ error: "refused" });
  expect((await post(undefined, HOME)).status).toBe(403); // the sixth wasn't given back
  expect((await post(undefined, ELSEWHERE)).status).toBe(202); // another address isn't affected
  await db.query("update sprite_runs set started = now() - interval '25 hours'");
  expect((await post(undefined, HOME)).status).toBe(403); // and it still isn't on the next day
});

test("failures of an earlier day don't use up today's five", async () => {
  vi.stubEnv("SPRITE_FAKE", "failed");
  for (let i = 0; i < 5; i++) await draw(undefined, HOME);
  await db.query("update sprite_runs set started = now() - interval '25 hours'");
  await draw(undefined, HOME);
  expect((await post(undefined, HOME)).status).toBe(202);
});

test("a drawing whose server died gives the free sprite back, once, and its reservation stays counted", async () => {
  await start(undefined, HOME);
  newBrowser(); // so that it isn't the browser that finds its own dead run
  await db.query("update sprite_runs set started = now() - interval '5 minutes'");
  expect((await post(undefined, HOME)).status).toBe(403);
  await db.query("update sprite_runs set started = now() - interval '7 minutes'");
  expect((await post(undefined, HOME)).status).toBe(202);
  newBrowser();
  expect((await post(undefined, HOME)).status).toBe(403);
  expect(await spent()).toBeCloseTo(2 * 0.1055, 6);
});

test("a run that ends twice counts its cost and gives back once", async () => {
  const { run } = await start(undefined, HOME);
  await end(run, 0.07, "refused");
  const { run: next } = await start(undefined, { ...HOME, ...AGAIN });
  await end(run, 0.07, "refused");
  expect(await spent()).toBeCloseTo(0.07 + 0.1055, 6);
  await end(next, 0.08);
  await end(next, 0.08);
  expect(await spent()).toBeCloseTo(0.15, 6);
  expect((await post(undefined, HOME)).status).toBe(403);
});

test("free sprites stop at the daily cap, at once or one by one, and what a drawing didn't cost makes room", async () => {
  vi.stubEnv("DAILY_BUDGET_USD", "0.33"); // room for three at the most a drawing can cost, $0.1055
  const replies = await Promise.all(Array.from({ length: 12 }, () => (newBrowser(), post())));
  expect(replies.map(({ status }) => status).sort()).toEqual([202, 202, 202, ...Array(9).fill(429)]);
  expect(await replies.find(({ status }) => status === 429)!.json()).toEqual({ error: "too-many" });
  expect([drawings.length, await runs()]).toEqual([3, 3]);
  expect(await spent()).toBeCloseTo(3 * 0.1055, 6);

  const { rows } = await db.query<{ id: string }>("select id from sprite_runs");
  await end(rows[0].id, 0.01);
  newBrowser();
  expect((await post(undefined, HOME)).status).toBe(202); // 0.01 and three times 0.1055 are under the cap
  newBrowser();
  expect((await post()).status).toBe(429);
});

test("the fake generator leaves the cap alone on a dev server, and only there", async () => {
  vi.stubEnv("DAILY_BUDGET_USD", "0.2"); // room for one
  await start();
  const before = await spent();
  vi.stubEnv("NODE_ENV", "development");
  newBrowser();
  expect(await draw()).toMatchObject({ state: "done" });
  expect(await spent()).toBe(before);
  expect(await hasFreeSprite("another address")).toBe(true); // what the page says fits what a start does
  vi.stubEnv("DAILY_BUDGET_USD", "0");
  expect(await hasFreeSprite("another address")).toBe(false);
  newBrowser();
  expect(await start()).toEqual({ error: "too-many" });
  // The real generator counts wherever it runs.
  vi.stubEnv("DAILY_BUDGET_USD", "0.2");
  for (const name of ["VERCEL_PROJECT_PRODUCTION_URL", "AI_GATEWAY_TOKEN"]) vi.stubEnv(name, "set");
  for (const [server, fake] of [["development", ""], ["production", "1"]]) {
    vi.stubEnv("NODE_ENV", server);
    vi.stubEnv("SPRITE_FAKE", fake);
    newBrowser();
    expect(await start()).toEqual({ error: "too-many" });
  }
});

test("a start that the cap refused doesn't use the free sprite", async () => {
  vi.stubEnv("DAILY_BUDGET_USD", "0");
  expect((await post(undefined, HOME)).status).toBe(429);
  vi.stubEnv("DAILY_BUDGET_USD", "1");
  expect((await post(undefined, HOME)).status).toBe(202);
});

test.each(["select id, encode", "insert into free_spend"])("a start that the database fails at '%s' leaves no run and doesn't use the free sprite", async (statement) => {
  let taken = false;
  let failures = 0;
  setQuery(async (text, values) => {
    if (taken && failures === 0 && text.startsWith(statement)) {
      failures++;
      throw new Error("no answer");
    }
    if (text.startsWith("insert into sprite_runs")) taken = true;
    return (await db.query<Record<string, unknown>>(text, values)).rows;
  });
  expect((await post(undefined, HOME)).status).toBe(502);
  expect(await runs()).toBe(0);
  expect((await post(undefined, HOME)).status).toBe(202);
});

test("the cap is $2 unless set, a new UTC day has its own, and one that isn't a number lets nothing through", async () => {
  await db.query("insert into free_spend values ((now() at time zone 'utc')::date, 1.95), ((now() at time zone 'utc')::date - 1, 1.95)");
  expect((await post()).status).toBe(429);
  await db.query("update free_spend set usd = 1.89 where day = (now() at time zone 'utc')::date");
  expect((await post()).status).toBe(202);
  for (const wrong of ["$5", "NaN", "Infinity", "-1"]) {
    vi.stubEnv("DAILY_BUDGET_USD", wrong);
    newBrowser();
    expect((await post()).status).toBe(429);
  }
});

test("a deleted sprite's id is never used again", async () => {
  const { run } = await draw();
  await deleteOwnSprite(run, browserKey(jar.get(VISITOR_COOKIE)!));
  for (const next of [() => {}, newBrowser]) {
    next();
    await forgetBrowser();
    expect(await start(undefined, { "x-run": run })).toEqual({ error: "failed" });
  }
  expect(drawings).toHaveLength(0);
  expect(await look(run)).toEqual({ error: "failed" });
});

test("the photo is neither stored nor logged", async () => {
  await draw();
  await forgetBrowser();
  vi.stubEnv("SPRITE_FAKE", "failed");
  await draw(new Uint8Array(other));
  const tables = await Promise.all(["free_spend", "reference_sprites", "drawing_pictures", "sprite_runs", "match_limits"].map((name) => db.query<Record<string, unknown>>(`select * from ${name}`)));
  expect(tables.slice(1, 3).flatMap(({ rows }) => rows)).toEqual([]);
  expect(tables[0].rows).toEqual([{ day: expect.any(Date), usd: "0.0000" }]);
  // How often this browser and this address had a photo checked, and how often the site did. Not what was found.
  for (const limit of tables[4].rows) expect(limit).toEqual({ key: expect.stringMatching(/^((check-(browser|address)-(hour|day)|send-address-hour):[0-9a-f]{64}|check-site:everyone)$/), since: expect.any(Date), used: expect.any(Number) });
  // A run holds what is listed here, so a new column has to be looked at.
  const row = { id: expect.any(String), visitor: expect.stringMatching(/^[0-9a-f]{64}$/), started: expect.any(Date), problem: null, sprite: null, scaled: null, fingerprint: null, kind: "front", cost: "0", free_for: expect.stringMatching(/^[0-9a-f]{64}$/), free_slot: 1, free_browser: null, credit_from: null, credit_slot: null, made_by: null };
  expect(tables[3].rows).toEqual([
    { ...row, sprite: expect.any(Uint8Array), scaled: expect.any(Uint8Array), fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) },
    { ...row, problem: "failed", free_slot: null },
  ]);
  expect(JSON.stringify(tables[3].rows)).not.toContain("198.51.100."); // the address
  // Neither the photo as sent nor its checked copy can be confirmed by hashing the file.
  const { fingerprint, visitor } = tables[3].rows[0];
  for (const file of [photo, (await checkedPhoto(photo))!])
    for (const hash of ["md5", "sha1", "sha256", "sha512"]) expect([fingerprint, visitor]).not.toContain(createHash(hash).update(file).digest("hex"));
  expect([...log.mock.calls, ...consoleError.mock.calls].flat()).toEqual(["check: fine", "sprite: made, $0.0000", "check: fine", "sprite: failed, $0.0000"]);
});

/** Signs a member in whose address has no free sprite left, with one pack of so many credits. */
async function buyer(credits: number, id = "ada") {
  await db.query(`insert into members (id, name, email, "emailVerified") values ($1, '', $1, true)`, [id]);
  await db.query("insert into credit_purchases (checkout_session, member_id, credits) values ($1, $2, $3)", [`cs_live_${id}`, id, credits]);
  if (!(await db.query("select from sprite_runs where free_for is not null")).rows.length) await draw(undefined, HOME);
  signedIn = id;
}
const paidStart = (headers = {}) => post(undefined, { ...HOME, ...AGAIN, ...headers });
/** Lets everyone have photos checked again, so that another limit comes first. */
const forgetChecks = () => db.query("delete from match_limits");

test("a sprite belongs to whoever was signed in when it was started, free or paid, and a guest's to no member", async () => {
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada', true); insert into credit_purchases (checkout_session, member_id, credits) values ('cs_live_1', 'ada', 1)`);
  await draw(undefined, { ...HOME, ...AGAIN });
  signedIn = "ada";
  await forgetBrowser();
  await draw(undefined, AGAIN); // free, at another address
  await draw(undefined, { ...HOME, ...AGAIN });
  expect((await db.query("select made_by, credit_from from sprite_runs order by started")).rows).toEqual([
    { made_by: null, credit_from: null },
    { made_by: "ada", credit_from: null },
    { made_by: "ada", credit_from: "cs_live_1" },
  ]);
});

test("a member's free sprite comes first, then each drawing uses a credit, and without one it stops", async () => {
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada', true); insert into credit_purchases (checkout_session, member_id, credits) values ('cs_live_1', 'ada', 2)`);
  signedIn = "ada";
  for (const left of [2, 1, 0]) {
    expect(await draw(undefined, { ...HOME, ...AGAIN })).toMatchObject({ state: "done" });
    expect(await creditBalance("ada")).toBe(left);
  }
  const refused = await paidStart();
  expect([refused.status, await refused.json()]).toEqual([403, { error: "free-used" }]);
  expect(paid()).toBe(3);
});

test.each([["one browser", () => {}, 200], ["twenty browsers", newBrowser, 403]])("twenty requests at once from %s with one credit make one drawing", async (_, next, others) => {
  await buyer(1);
  const statuses = await Promise.all(Array.from({ length: 20 }, () => (next(), paidStart().then(({ status }) => status))));
  expect(statuses.sort()).toEqual([202, ...Array(19).fill(others)].sort());
  expect([drawings.length, await creditBalance("ada")]).toEqual([1, 0]);
});

test("a guest, and a member without credits, can't use somebody else's", async () => {
  await buyer(1);
  await buyer(1, "bob");
  await db.query("delete from credit_purchases where member_id = 'bob'");
  for (const who of [null, "bob"]) {
    signedIn = who;
    expect((await paidStart()).status).toBe(403);
  }
  expect(await creditBalance("ada")).toBe(1);
});

/** Gives this browser a guest's pack, at an address without a free sprite. Returns its key. */
async function guestBuyer(credits: number) {
  const value = newGuestValue();
  await db.query("insert into credit_purchases (checkout_session, browser, email, credits) values ($1, $2, 'ada@example.com', $3)", [`cs_live_${value}`, keyOfGuest(value), credits]);
  if (!(await db.query("select from sprite_runs where free_for is not null")).rows.length) await draw(undefined, HOME);
  jar.set(guestCookie(), value);
  return keyOfGuest(value);
}

test("a guest spends the credits of their browser, signed in or not, and another browser can't, whatever it knows", async () => {
  const key = await guestBuyer(3);
  const value = jar.get(guestCookie())!;
  await end((await (await paidStart()).json()).run, 0.07);
  signedIn = "ada"; // with another address, so nothing has moved
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada', true)`);
  await end((await (await paidStart()).json()).run, 0.07);
  expect(await creditBalance(key)).toBe(1);
  signedIn = null;
  for (const other of [undefined, newGuestValue(), key, value.toUpperCase()]) {
    if (other) jar.set(guestCookie(), other);
    else jar.delete(guestCookie());
    expect((await paidStart()).status).toBe(403);
  }
  expect(await creditBalance(key)).toBe(1);
});

test("a guest's failed drawing gives its credit back, and those of a day may cost as much as a member's", async () => {
  const key = await guestBuyer(1);
  for (let i = 0; i < 10; i++) await end((await (await paidStart()).json()).run, 0.1055, "refused");
  expect((await paidStart()).status).toBe(429);
  expect(await creditBalance(key)).toBe(1);
});

test("a guest's address goes once every credit is used for good, and not while one can come back", async () => {
  await guestBuyer(2);
  const kept = async () => (await deleteExpired(), (await db.query<{ email: string }>("select email from credit_purchases")).rows[0].email);
  await end((await (await paidStart()).json()).run, 0.07);
  expect(await kept()).toBe("ada@example.com");
  const { run } = await (await paidStart()).json();
  expect(await kept()).toBe("ada@example.com");
  await end(run, 0.07);
  expect(await kept()).toBeNull();
});

test("the same photo gives a member the saved sprite without a credit", async () => {
  await buyer(1);
  expect(await start(undefined, HOME)).toMatchObject({ state: "done" });
  expect(await creditBalance("ada")).toBe(1);
});

test("a failed drawing gives its credit back once", async () => {
  await buyer(2);
  const { run } = await (await paidStart()).json();
  expect(await creditBalance("ada")).toBe(1);
  await end(run, 0.07, "refused");
  expect(await creditBalance("ada")).toBe(2);
  await paidStart();
  await end(run, 0.07, "refused");
  expect(await creditBalance("ada")).toBe(1);
});

test("a paid drawing whose server died gives its credit back", async () => {
  await buyer(1);
  await paidStart();
  await db.query("update sprite_runs set started = now() - interval '7 minutes'");
  newBrowser();
  expect((await paidStart()).status).toBe(202);
  expect(await creditBalance("ada")).toBe(0);
});

test("credits work after the daily cap is reached, and the cap doesn't count them, made or failed", async () => {
  vi.stubEnv("DAILY_BUDGET_USD", "0.11"); // room for one
  await buyer(3);
  await db.query("update free_spend set usd = 0.11");
  await forgetBrowser();
  await end((await start(undefined, AGAIN)).run, 0.08); // from an address and a browser that still have their free sprite
  await end((await start(undefined, AGAIN)).run, 0.03, "refused");
  expect([await spent(), await creditBalance("ada")]).toEqual([0.11, 2]);
  expect((await db.query("select cost, credit_from, free_for from sprite_runs order by started desc limit 2")).rows).toEqual([
    { cost: "0.03", credit_from: "cs_live_ada", free_for: null }, { cost: "0.08", credit_from: "cs_live_ada", free_for: null },
  ]);
  signedIn = null;
  expect((await post(undefined, AGAIN)).status).toBe(429);
});

test.each([["the free sprite of the address has gone", HOME, "2"], ["the day has none left", {}, "0"]])("with coins left, one press takes one coin and draws when %s, also pressed twice", async (_, at, cap) => {
  await buyer(2);
  if (at !== HOME) await forgetBrowser();
  vi.stubEnv("DAILY_BUDGET_USD", cap);
  const run = randomUUID();
  const presses = await Promise.all([run, run, randomUUID()].map((id) => post(undefined, { ...at, ...AGAIN, "x-run": id }).then((response) => response.json())));
  expect(new Set(presses.map((reply) => reply.run)).size).toBe(1);
  expect(presses.map(({ state }) => state)).toEqual(Array(3).fill("running"));
  expect([drawings.length, await creditBalance("ada")]).toEqual([1, 1]);
});

test("deleting a paid sprite gives nothing back, and its id is never used again", async () => {
  await buyer(2);
  const { run } = await draw(undefined, { ...HOME, ...AGAIN });
  await deleteOwnSprite(run, browserKey(jar.get(VISITOR_COOKIE)!));
  expect(await start(undefined, { ...HOME, ...AGAIN, "x-run": run })).toEqual({ error: "failed" });
  await db.query("update sprite_runs set started = now() - interval '1 year'");
  await paidStart();
  expect(await creditBalance("ada")).toBe(1);
});

test.each([["the most a drawing can cost", 0.1055, 10], ["the price of a picture", 0.0755, 13], ["a fifth of that", 0.0211, 46]])("a member whose failed paid drawings cost %s waits after $1.055 in a day, and keeps the credits", async (_, cost, failures) => {
  await buyer(1);
  for (let i = 0; i < failures; i++) {
    await end((await (await paidStart()).json()).run, cost, "refused");
    await forgetChecks();
  }
  const refused = await paidStart();
  expect([refused.status, await refused.json()]).toEqual([429, { error: "too-many-failed" }]);
  expect([await creditBalance("ada"), await runs()]).toEqual([1, failures + 1]); // and the free one
  await db.query("update sprite_runs set started = now() - interval '25 hours'");
  expect((await paidStart()).status).toBe(202);
});

test("a paid drawing whose server died counts at the most it can cost", async () => {
  await buyer(1);
  for (let i = 0; i < 10; i++) {
    expect((await paidStart()).status).toBe(202);
    await db.query("update sprite_runs set started = now() - interval '7 minutes' where cost is null and problem is null");
    await forgetChecks();
  }
  expect(await (await paidStart()).json()).toEqual({ error: "too-many-failed" });
});

test("a burst of paid drawings can't fail at more than that either", async () => {
  await buyer(15);
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((newBrowser(), await paidStart()).status);
  expect(statuses).toEqual([...Array(10).fill(202), 429, 429]);
  expect(await creditBalance("ada")).toBe(5);
  await drawAll(); // all of them work out, so there is room again
  expect((newBrowser(), await paidStart()).status).toBe(202);
});

test("a paid start that the database fails uses no credit", async () => {
  await buyer(1);
  let started = false;
  setQuery(async (text, values) => {
    if (started) {
      started = false;
      throw new Error("no answer");
    }
    if (text.includes("credit_from, credit_slot) select")) started = true;
    return (await db.query<Record<string, unknown>>(text, values)).rows;
  });
  expect((await paidStart({ "x-again": "0" })).status).toBe(200); // the saved sprite, before any credit
  expect((await post(new Uint8Array(other), HOME)).status).toBe(502);
  expect(await creditBalance("ada")).toBe(1);
});

// The check of the photo. CHECK_FAKE is what the fake one finds.
const ANYWAY = { "x-anyway": "1" };
const checks = () => log.mock.calls.filter(([line]) => String(line).startsWith("check:")).length;

test.each(["unsafe", "under-18", "not-real", "no-person"])("a photo that is %s starts no drawing and takes nothing, whatever the visitor asks", async (reason) => {
  vi.stubEnv("CHECK_FAKE", reason);
  await buyer(1);
  for (const headers of [HOME, { ...HOME, ...ANYWAY }, { ...HOME, ...AGAIN, ...ANYWAY }]) {
    const response = await post(undefined, headers);
    expect([response.status, await response.json()]).toEqual([422, { error: "refused", checked: expect.any(String) }]);
  }
  expect([drawings.length, await runs(), await creditBalance("ada")]).toEqual([0, 0, 1]);
  vi.stubEnv("CHECK_FAKE", "");
  expect((await post(new Uint8Array(other), HOME)).status).toBe(202); // the free sprite is still there
});

test("a photo with warnings waits for the visitor, and takes nothing until they go on", async () => {
  vi.stubEnv("CHECK_FAKE", "feet,dark");
  const warned = await post(undefined, HOME);
  expect([warned.status, await warned.json()]).toEqual([200, { warning: "not-whole", checked: expect.any(String) }]);
  expect([drawings.length, await runs()]).toEqual([0, 0]);
  expect((await post(undefined, { ...HOME, ...ANYWAY })).status).toBe(202);
  expect([drawings.length, await runs()]).toEqual([1, 1]);
});

test.each([["1", "", 0.25, 0.75], ["4", "", 0, 0.5], ["4", "1", 0, 0.5]])("a started drawing of %s people, group sprites \"%s\", says where the nearest person is", async (people, groups, left, right) => {
  vi.stubEnv("GROUP_SPRITES", groups);
  vi.stubEnv("CHECK_FAKE", people);
  expect(await (await post(undefined, ANYWAY)).json()).toMatchObject({ state: "running", person: { top: 0, bottom: 1, left, right } });
});

test.each(["", "1"])("a photo of one person is drawn whole, group sprites \"%s\"", async (groups) => {
  vi.stubEnv("GROUP_SPRITES", groups);
  vi.stubEnv("CHECK_FAKE", "1");
  await draw();
  expect(await sharp(drawnFrom.at(-1)!).metadata()).toMatchObject({ width: 300, height: 400 });
});

test("the answer that the browser keeps can't be read there, and its length says nothing either", async () => {
  const lengths = new Set<number>();
  for (const found of ["unsafe", "under-18", "dark", Object.keys(FLAWS).join(",")]) {
    vi.stubEnv("CHECK_FAKE", found);
    const { checked } = (await (await post()).json()) as { checked: string };
    expect(Buffer.from(checked, "base64url").toString("latin1")).not.toMatch(/refused|under|flaws|verdict/);
    lengths.add(checked.length);
  }
  expect(lengths.size).toBe(1);
});

test("the same photo is answered from its first check, and only for the browser and the photo it was given for", async () => {
  vi.stubEnv("CHECK_FAKE", "no-person");
  const { checked } = await start(undefined, HOME);
  vi.stubEnv("CHECK_FAKE", ""); // so another answer than the first shows a second check
  const again = { ...HOME, "x-checked": checked };
  expect(await start(undefined, again)).toEqual({ error: "refused", checked });
  expect(checks()).toBe(1);
  expect((await post(new Uint8Array(other), again)).status).toBe(202);
  newBrowser();
  expect((await post(undefined, { ...ELSEWHERE, "x-checked": checked })).status).toBe(202);
  expect(checks()).toBe(3);
});

test("an answer that was changed, is a day old or was made up counts for nothing", async () => {
  vi.stubEnv("CHECK_FAKE", "no-person");
  const { checked } = (await start(undefined, HOME)) as { checked: string };
  const bytes = Buffer.from(checked, "base64url");
  bytes[bytes.length - 1] ^= 1;
  const short = checked.slice(0, 30);
  for (const made of [bytes.toString("base64url"), short, "x", ".", btoa('{"verdict":{"flaws":[]}}')]) expect(await start(undefined, { ...HOME, "x-checked": made })).toMatchObject({ error: "refused" });
  expect(checks()).toBe(6);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 25 * 3_600_000 });
  await start(undefined, { ...HOME, "x-checked": checked });
  vi.useRealTimers();
  expect(checks()).toBe(7);
});

test("a saved sprite, a running drawing and a visitor with nothing left need no check", async () => {
  const first = await draw(undefined, HOME);
  expect(checks()).toBe(1);
  expect(await start(undefined, HOME)).toEqual(first);
  expect(await start(new Uint8Array(other), HOME)).toEqual({ error: "free-used" });
  await forgetBrowser();
  const { run } = await start(new Uint8Array(other), ELSEWHERE);
  expect(checks()).toBe(2);
  expect(await start(new Uint8Array(other), { ...ELSEWHERE, ...AGAIN })).toEqual({ run, state: "running" });
  vi.stubEnv("DAILY_BUDGET_USD", "0");
  newBrowser();
  expect(await start()).toEqual({ error: "too-many" });
  expect(checks()).toBe(2);
});

/** Presses with a photo that is refused, so that no drawing gets in the way of the next one. */
const press = (headers?: Record<string, string>) => post(undefined, headers);
const age = (hours: number) => db.query(`update match_limits set since = since - interval '${hours} hours'`);

test("a browser gets 10 checks an hour and 30 a day, wherever it is, and hears when the next one is", async () => {
  vi.stubEnv("CHECK_FAKE", "no-person");
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 10; i++) expect((await press()).status).toBe(422);
    const refused = await press();
    expect([refused.status, await refused.json()]).toEqual([429, { error: "photo-limit", wait: expect.any(Number) }]);
    await age(1.01);
  }
  const { wait } = (await (await press()).json()) as { wait: number };
  expect(wait / 3600).toBeCloseTo(24 - 3 * 1.01, 1);
  expect(checks()).toBe(30);
  newBrowser();
  expect((await press()).status).toBe(422);
});

test.each([["a member with a credit", () => buyer(1)], ["a guest whose browser has one", () => guestBuyer(1)]])("%s gets 30 checks an hour and 90 a day per browser", async (_, buy) => {
  await buy();
  await forgetChecks();
  log.mockClear();
  vi.stubEnv("CHECK_FAKE", "no-person");
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 30; i++) expect((await press(AGAIN)).status).toBe(422);
    const refused = await press(AGAIN);
    expect([refused.status, await refused.json()]).toEqual([429, { error: "photo-limit", wait: expect.any(Number) }]);
    await age(1.01);
  }
  expect((await press(AGAIN)).status).toBe(429); // the day's
  expect(checks()).toBe(90);
});

// The first ten are checked for a member with a credit, so this also shows that the two limits count together.
test.each<[string, () => unknown]>([
  ["a guest", () => (signedIn = null)],
  ["a member who never bought any", () => (signedIn = "bob")],
  ["a member whose pack was refunded", () => db.query("update credit_purchases set refunded = now()")],
  ["a member who spent the last one", () => db.query("update sprite_runs set credit_from = 'cs_live_ada', credit_slot = 1")],
])("%s is refused at the eleventh check of the hour", async (_, lose) => {
  await db.query(`insert into members (id, name, email, "emailVerified") values ('bob', '', 'bob', true)`);
  await buyer(1);
  await forgetBrowser(); // so that a free sprite is left at each new address, and the check comes
  await forgetChecks();
  vi.stubEnv("CHECK_FAKE", "no-person");
  for (let i = 0; i < 10; i++) expect((await press(AGAIN)).status).toBe(422);
  await lose();
  expect((await press(AGAIN)).status).toBe(429);
});

test("a guest without credits is refused at the eleventh check of the hour, whatever another browser holds", async () => {
  await guestBuyer(1);
  jar.set(guestCookie(), newGuestValue());
  await forgetBrowser();
  await forgetChecks();
  vi.stubEnv("CHECK_FAKE", "no-person");
  for (let i = 0; i < 10; i++) expect((await press(AGAIN)).status).toBe(422);
  expect((await press(AGAIN)).status).toBe(429);
});

test("a member with a credit still meets the limits of the address and of the site", async () => {
  await buyer(1);
  await forgetChecks();
  vi.stubEnv("CHECK_FAKE", "no-person");
  for (let i = 0; i < 30; i++) expect((await (newBrowser(), paidStart())).status).toBe(422);
  newBrowser();
  expect((await paidStart()).status).toBe(429);
  expect((await press(AGAIN)).status).toBe(422); // the same browser at another address
  vi.stubEnv("DAILY_CHECKS", "31");
  expect((await press(AGAIN)).status).toBe(429);
});

test("an address gets 30 checks an hour, whatever the browser", async () => {
  vi.stubEnv("CHECK_FAKE", "no-person");
  const next = () => (newBrowser(), press(HOME));
  for (let i = 0; i < 30; i++) expect((await next()).status).toBe(422);
  const refused = await next();
  expect([refused.status, await refused.json()]).toEqual([429, { error: "photo-limit", wait: expect.any(Number) }]);
  newBrowser();
  expect((await press(ELSEWHERE)).status).toBe(422);
});

test("an address sends at most 300 photos an hour, also ones that can't be read", async () => {
  const send = (headers: Record<string, string>) => post("not a photo", headers);
  expect((await send(HOME)).status).toBe(415);
  await db.query("update match_limits set used = 299 where key like 'send-address-hour:%'");
  expect((await send(HOME)).status).toBe(415);
  newBrowser();
  const refused = await send(HOME);
  expect([refused.status, await refused.json()]).toEqual([429, { error: "photo-limit", wait: expect.any(Number) }]);
  expect((await send(ELSEWHERE)).status).toBe(415);
  await age(1.01);
  expect((await send(HOME)).status).toBe(415);
});

test("visitors without a credit get 36,000 checks a day together, and one over their own limit uses up none of them", async () => {
  vi.stubEnv("CHECK_FAKE", "no-person");
  for (let i = 0; i < 15; i++) await press();
  await db.query("update match_limits set used = used + 35989 where key = 'check-site:everyone'"); // 35,999 with the 10 above
  newBrowser();
  expect((await press()).status).toBe(422);
  const refused = await press();
  expect([refused.status, await refused.json()]).toEqual([429, { error: "photo-limit", wait: expect.any(Number) }]);
});

test("the last tenth of the day's 40,000 checks is kept for visitors with a credit", async () => {
  await buyer(1);
  await forgetBrowser();
  await forgetChecks();
  vi.stubEnv("CHECK_FAKE", "no-person");
  await press(AGAIN);
  await db.query("update match_limits set used = 39999 where key = 'check-site:everyone'");
  signedIn = null;
  expect((await press(AGAIN)).status).toBe(429);
  signedIn = "ada";
  expect((await press(AGAIN)).status).toBe(422);
  expect((await press(AGAIN)).status).toBe(429);
});

test.each([["1", [422, 429]], ["0", [429, 429]], ["lots", [429, 429]]])("DAILY_CHECKS sets the site's limit: %s", async (setting, statuses) => {
  vi.stubEnv("CHECK_FAKE", "no-person");
  vi.stubEnv("DAILY_CHECKS", setting);
  expect([(await press()).status, (await press()).status]).toEqual(statuses);
});

test("while DAILY_CHECKS stops every check nobody hears a time to wait, and nobody's own limit is used", async () => {
  vi.stubEnv("CHECK_FAKE", "no-person");
  vi.stubEnv("DAILY_CHECKS", "0");
  for (let i = 0; i <= 10; i++) expect(await (await press()).json()).toEqual({ error: "photo-limit" });
  vi.stubEnv("DAILY_CHECKS", "");
  expect((await press()).status).toBe(422);
});

/** The route with the real check, whose services answer as given. Nothing can be drawn. */
async function withServices(answer: (host: string) => Response) {
  vi.stubEnv("SPRITE_FAKE", "");
  vi.stubEnv("AI_GATEWAY_TOKEN", "the-safety-key");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "site.example");
  network.mockImplementation(async (url) => answer(new URL(String(url)).host));
  const response = await post();
  const called = network.mock.calls.map(([url]) => new URL(String(url)).host);
  network.mockReset();
  return { response, called };
}
const SAFE = { sexual: false, "self-harm": false, "self-harm/intent": false, "self-harm/instructions": false, "violence/graphic": false };
const moderated = (found: object = {}) => Response.json({ results: [{ categories: { ...SAFE, ...found } }] });

test("an unsafe photo goes to the safety service only, and neither the log nor the database says what it was", async () => {
  const { response, called } = await withServices(() => moderated({ sexual: true }));
  expect([response.status, await response.json()]).toEqual([422, { error: "refused", checked: expect.any(String) }]);
  expect(called).toEqual(["ai-gateway.vercel.sh"]);
  expect([drawings.length, await runs()]).toEqual([0, 0]);
  expect(log.mock.calls).toEqual([["check: refused"]]);
  const kept = JSON.stringify((await db.query("select * from match_limits")).rows);
  expect(kept).not.toMatch(/sexual|refused/);
});

test.each([
  ["the safety service", (host: string) => (host === "ai-gateway.vercel.sh" ? new Response("", { status: 500 }) : Response.json({})), "the safety check answered 500"],
  ["Jev", (host: string) => (host === "ai-gateway.vercel.sh" ? moderated() : new Response("", { status: 503 })), "Jev answered 503"],
])("when %s is down nothing is drawn or taken, and the page says so", async (_, answer, logged) => {
  const { response } = await withServices(answer);
  expect([response.status, await response.json()]).toEqual([502, { error: "unchecked" }]);
  expect([drawings.length, await runs()]).toEqual([0, 0]);
  expect(consoleError.mock.calls).toEqual([["check failed:", logged]]);
});

test("a picture that Jev can't read isn't a photo", async () => {
  const { response } = await withServices((host) => (host === "ai-gateway.vercel.sh" ? moderated() : new Response("", { status: 400 })));
  expect([response.status, await response.json()]).toEqual([415, { error: "not-a-photo" }]);
});

test("at the limit no service is asked", async () => {
  vi.stubEnv("CHECK_FAKE", "no-person");
  for (let i = 0; i < 10; i++) await press();
  const { response, called } = await withServices(() => moderated());
  expect([response.status, called]).toEqual([429, []]);
});

test("of several people the one the check chose is drawn, cut out of the photo", async () => {
  const two = await sharp({ create: { width: 1000, height: 400, channels: 3, background: "#00f" } })
    .composite([{ input: { create: { width: 500, height: 400, channels: 3, background: "#f00" } }, left: 0, top: 0 }]).jpeg().toBuffer();
  vi.stubEnv("CHECK_FAKE", "several-people"); // the left half
  expect((await post(new Uint8Array(two), ANYWAY)).status).toBe(202);
  await drawAll();
  const { data, info } = await sharp(drawnFrom.at(-1)!).raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([550, 400]);
  expect(data[0]).toBeGreaterThan(200);
});

test.each([["", "1"], ["2,dark", "2"], ["3", "3"], ["4", "4"], ["more", "more"]])("the generator hears how many people the check counted: %o gives %s, from a new check and from the browser's own answer", async (found, people) => {
  vi.stubEnv("CHECK_FAKE", found);
  const first = await post(undefined, ANYWAY);
  const { checked } = (await first.json()) as { checked: string };
  await drawAll();
  expect(drawnPeople.at(-1)).toBe(people);
  vi.stubEnv("CHECK_FAKE", "unsafe"); // so a second check would show
  await forgetBrowser();
  expect((await post(undefined, { ...ANYWAY, ...AGAIN, "x-checked": checked })).status).toBe(202);
  await drawAll();
  expect([drawnPeople.length, drawnPeople.at(-1)]).toEqual([2, people]);
  expect(log.mock.calls.flat().filter((line) => String(line).startsWith("check:"))).toEqual([people === "1" ? "check: fine" : "check: warned"]); // and the log doesn't say how many
});

test.each([
  ["a question", "", CHECK_QUESTIONS.sharpness, "instructions", "sharp", "crisp"],
  ["a question", "1", GROUP_CHECK_QUESTIONS.bare, "instructions", "undressed", "unclothed"],
  ["the text in front of a question", "", ABOUT, "nearest", "nearest", "closest"],
  ["the text in front of a question", "1", ABOUT, "nearest", "nearest", "closest"],
])("after one word of %s changes, with GROUP_SPRITES=%j, a kept answer leads to a new check, and it counts again once the word is back", async (_, setting, text: object, name, word, other) => {
  const words = String(Reflect.get(text, name));
  expect(words).toContain(word);
  vi.stubEnv("GROUP_SPRITES", setting);
  vi.stubEnv("CHECK_FAKE", "no-person");
  const { checked } = (await start(undefined, HOME)) as { checked: string };
  try {
    Reflect.set(text, name, words.replace(word, other));
    await start(undefined, { ...HOME, "x-checked": checked });
    expect(checks()).toBe(2);
  } finally {
    Reflect.set(text, name, words);
  }
  await start(undefined, { ...HOME, "x-checked": checked });
  expect(checks()).toBe(2);
});

test("with group sprites on, every refusal has the one reply and takes nothing", async () => {
  vi.stubEnv("GROUP_SPRITES", "1");
  vi.stubEnv("CHECK_FAKE", "unsafe");
  await buyer(1);
  for (const reason of ["unsafe", "not-real", "no-person"]) {
    vi.stubEnv("CHECK_FAKE", reason);
    for (const headers of [HOME, { ...HOME, ...AGAIN, ...ANYWAY }]) expect(await start(undefined, headers)).toEqual({ error: "refused", checked: expect.any(String) });
  }
  expect([drawings.length, await runs(), await creditBalance("ada")]).toEqual([0, 0, 1]);
  vi.stubEnv("CHECK_FAKE", "");
  expect((await post(new Uint8Array(other), HOME)).status).toBe(202); // the free sprite is still there
});

test.each(["2", "4", "more"])("with group sprites on, a photo of %s people waits for the visitor, takes nothing until they go on, and is then drawn whole", async (people) => {
  vi.stubEnv("GROUP_SPRITES", "1");
  vi.stubEnv("CHECK_FAKE", people);
  const { checked } = await (await post(undefined, HOME)).json();
  expect(await (await post(undefined, { ...HOME, "x-checked": checked })).json()).toEqual({ warning: "several-people", checked });
  expect([drawings.length, await runs()]).toEqual([0, 0]);
  expect((await post(undefined, { ...HOME, ...ANYWAY, "x-checked": checked })).status).toBe(202);
  await drawAll();
  expect([await runs(), drawnPeople]).toEqual([1, [people]]);
  expect(await sharp(drawnFrom.at(-1)!).metadata()).toMatchObject({ width: 300, height: 400 });
  expect(log.mock.calls[0]).toEqual(["check: warned"]); // not how many
});

test.each([
  ["a refusal from before the setting was on", "", "under-18", "1"],
  ["a pass from before it was on", "", "4,dark", "1"],
  ["a refusal from while it was on", "1", "unsafe", ""],
  ["a pass from while it was on", "1", "4,dark", ""],
])("%s leads to a new check after the switch, and counts again after a switch back", async (_, before, found, after) => {
  vi.stubEnv("GROUP_SPRITES", before);
  vi.stubEnv("CHECK_FAKE", found);
  const { checked } = await (await post(undefined, HOME)).json();
  expect(checks()).toBe(1);
  vi.stubEnv("GROUP_SPRITES", after);
  await post(undefined, { ...HOME, "x-checked": checked });
  expect(checks()).toBe(2);
  vi.stubEnv("GROUP_SPRITES", before);
  await post(undefined, { ...HOME, "x-checked": checked });
  expect(checks()).toBe(2);
});

// Group sprites, with the setting on. The most a drawing can cost is $0.1055, and $0.1255 for five or more people.

/** Turns the setting on, and has the check find so many people. */
function groupOf(people: string) {
  vi.stubEnv("GROUP_SPRITES", "1");
  vi.stubEnv("CHECK_FAKE", people);
}
const sizeOf = async (url: string) => {
  const { width, height } = await sharp(Buffer.from(url.split(",")[1], "base64")).metadata();
  return [width, height];
};

test.each([["1", [80, 80]], ["2", [96, 96]], ["4", [144, 96]], ["more", [256, 128]]])("a photo of %s people gives one sprite of them on the result screen, on its own page and in the box", async (people, size) => {
  groupOf(people);
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada', true)`);
  signedIn = "ada";
  const { run, sprite } = await draw(undefined, ANYWAY);
  expect(await sizeOf(sprite)).toEqual(size);
  expect((await findSprite(run))?.sprite).toBe(sprite);
  expect(await ownSprites(undefined, "ada")).toMatchObject([{ run, size: { width: size[0], height: size[1] } }]);
});

test.each([["1", 0.1055], ["2", 0.1055], ["3", 0.1055], ["4", 0.1055], ["more", 0.1255]])("a start for %s people reserves $%d, and the end settles it to the real cost", async (people, most) => {
  groupOf(people);
  await start(undefined, ANYWAY);
  expect(await spent()).toBeCloseTo(most, 6);
  await drawAll(); // the fake one costs nothing
  expect(await spent()).toBeCloseTo(0, 6);
});

test("with the setting off a photo of five or more people reserves what one person's does, because one is drawn", async () => {
  vi.stubEnv("CHECK_FAKE", "more");
  const { run } = await start(undefined, ANYWAY);
  expect(await spent()).toBeCloseTo(0.1055, 6);
  await drawAll();
  expect(await sizeOf((await look(run)).sprite)).toEqual([80, 80]);
});

test("the last of a day's cap can be enough for four people and too little for five", async () => {
  vi.stubEnv("DAILY_BUDGET_USD", "0.12");
  groupOf("more");
  expect(await start(undefined, { ...HOME, ...ANYWAY })).toMatchObject({ error: "too-many" });
  expect([await runs(), await spent()]).toEqual([0, 0]);
  groupOf("4");
  expect((await post(new Uint8Array(other), { ...HOME, ...ANYWAY })).status).toBe(202);
});

test("where that is so, a button that named a credit draws five with the credit, and four with the free sprite", async () => {
  await buyer(1);
  await db.query("delete from free_spend");
  vi.stubEnv("DAILY_BUDGET_USD", "0.12");
  for (const [people, left] of [["more", 0], ["4", 0]] as const) {
    groupOf(people);
    await forgetBrowser();
    expect(await draw(undefined, { ...AGAIN, ...ANYWAY })).toMatchObject({ state: "done" });
    expect(await creditBalance("ada")).toBe(left);
  }
  expect((await db.query("select credit_from from sprite_runs order by started desc limit 2")).rows).toEqual([{ credit_from: null }, { credit_from: "cs_live_ada" }]);
});

test.each(["4", "more"])("a group of %s takes one free sprite, or one credit of a member or a guest, and a failure gives it back", async (people) => {
  const key = await guestBuyer(1);
  const guest = jar.get(guestCookie())!;
  await buyer(1);
  groupOf(people);
  for (const [who, holder] of [["ada", "ada"], [null, key]] as const) {
    signedIn = who;
    if (who) jar.delete(guestCookie());
    else jar.set(guestCookie(), guest);
    vi.stubEnv("SPRITE_FAKE", "failed");
    await paidStart(ANYWAY);
    expect(await creditBalance(holder)).toBe(0);
    await drawAll();
    expect(await creditBalance(holder)).toBe(1);
    vi.stubEnv("SPRITE_FAKE", "1");
    expect(await draw(undefined, { ...HOME, ...AGAIN, ...ANYWAY })).toMatchObject({ state: "done" });
    expect(await creditBalance(holder)).toBe(0);
  }
  jar.delete(guestCookie());
  newBrowser();
  vi.stubEnv("SPRITE_FAKE", "failed");
  await draw(undefined, { ...ELSEWHERE, ...ANYWAY });
  vi.stubEnv("SPRITE_FAKE", "1");
  expect(await draw(undefined, { ...ELSEWHERE, ...ANYWAY, ...AGAIN })).toMatchObject({ state: "done" });
  expect(await start(undefined, { ...ELSEWHERE, ...ANYWAY, ...AGAIN })).toMatchObject({ error: "free-used" });
});

test.each([["1", 10, 8], ["more", 10, 8]])("with the setting on, a paid drawing for %s people whose cost isn't known counts as $0.1255 of the $1.055 that failures may cost in a day", async (people, off, on) => {
  await buyer(30);
  vi.stubEnv("CHECK_FAKE", people);
  for (const [setting, most] of [["", off], ["1", on]] as const) {
    vi.stubEnv("GROUP_SPRITES", setting);
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((newBrowser(), await paidStart(ANYWAY)).status);
    expect(statuses).toEqual([...Array(most).fill(202), ...Array(11 - most).fill(429)]);
    await db.query("update sprite_runs set started = now() - interval '7 minutes' where cost is null"); // their servers died
    expect((newBrowser(), await paidStart(ANYWAY)).status).toBe(429);
    await db.query("update sprite_runs set started = now() - interval '25 hours'");
    await forgetChecks();
  }
});

/** How the sprite of this attempt ended, for the page /counts. */
const spriteOf = async (attempt: string) => {
  await drawAll(); // the notes too
  await drawAll(); // and those that a drawing left
  return (await db.query<{ detail: string }>("select detail from checkout_events where attempt = $1 and stage = 'sprite'", [attempt])).rows.map(({ detail }) => detail);
};
const paidAttempt = async () => {
  const attempt = randomUUID();
  await db.query("insert into checkout_events (attempt, stage) values ($1, 'confirmed')", [attempt]);
  return attempt;
};

test.each([
  ["made", {}, undefined],
  ["failed", { SPRITE_FAKE: "failed" }, undefined],
  ["refused", { SPRITE_FAKE: "refused" }, undefined],
  ["refused", { CHECK_FAKE: "under-18" }, undefined],
  ["refused", {}, "not a photo"],
])("the sprite after paying is counted as %s with %o and the photo %s", async (end, settings, body) => {
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  const attempt = await paidAttempt();
  await post(body, { "x-attempt": attempt });
  expect(await spriteOf(attempt)).toEqual([end]);
});

test("a saved sprite counts as made, and a warning as nothing yet", async () => {
  await draw();
  const [saved, warned] = [await paidAttempt(), await paidAttempt()];
  await post(undefined, { "x-attempt": saved });
  vi.stubEnv("CHECK_FAKE", "dark");
  newBrowser(); // with a free sprite left
  await post(new Uint8Array(other), { "x-attempt": warned });
  expect([await spriteOf(saved), await spriteOf(warned)]).toEqual([["made"], []]);
});

test("a sprite isn't counted for an attempt that didn't pay, or for no attempt", async () => {
  const attempt = randomUUID();
  await db.query("insert into checkout_events (attempt, stage, detail) values ($1, 'checkout', 'opened')", [attempt]);
  await post(undefined, { "x-attempt": attempt });
  await post("not a photo", { "x-attempt": "ada@example.com" });
  await spriteOf(attempt);
  expect((await db.query("select stage from checkout_events")).rows).toEqual([{ stage: "checkout" }]);
});

test("a sprite is drawn when its stage can't be counted", async () => {
  setQuery(async (text, values) => (text.includes("into checkout_events") ? Promise.reject(new Error("no answer")) : (await db.query<Record<string, unknown>>(text, values)).rows));
  expect(await draw(undefined, { "x-attempt": randomUUID() })).toMatchObject({ state: "done" });
});

describe("what analytics hears", () => {
  const ALWAYS = { distinct_id: "server", $process_person_profile: false, $ip: "192.0.2.1", $geoip_disable: true };
  let answer: () => Promise<Response>;

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
    answer = async () => Response.json({ status: "Ok" });
    network.mockImplementation((url) => (String(url) === "https://us.i.posthog.com/batch/" ? answer() : Promise.reject(new Error(`no ${url} here`))));
  });
  afterEach(() => void network.mockReset());

  /** Every event so far, whole, after all that was left for later. */
  async function heard() {
    while (drawings.length) await drawAll();
    return network.mock.calls.filter(([url]) => String(url).endsWith("/batch/")).flatMap(([, init]) => (JSON.parse(String(init?.body)) as { batch: object[] }).batch);
  }
  const event = (name: string, more: object) => ({ event: name, properties: { ...ALWAYS, ...more } });

  test("a free drawing and a paid one each count once, with nothing else in them", async () => {
    await buyer(1); // makes the free one first
    await paidStart();
    const spent = { seconds: 0, cost: 0 };
    expect(await heard()).toEqual([event("drawing made", { paid: false, ...spent }), event("drawing made", { paid: true, ...spent })]);
  });

  test.each([["failed", "drawing failed", { at: "drawing" }], ["refused", "drawing refused", { by: "drawing" }]])("a drawing that is %s says so", async (problem, name, how) => {
    vi.stubEnv("SPRITE_FAKE", problem);
    await start();
    expect(await heard()).toEqual([event(name, { ...how, paid: false, seconds: 0, cost: 0 })]);
  });

  test("a drawing whose server died counts once, when the next start finds it", async () => {
    await start();
    drawings = [];
    await db.query("update sprite_runs set started = now() - interval '7 minutes'");
    await Promise.all([deleteExpired(), deleteExpired()]);
    expect(await heard()).toEqual([event("drawing failed", { at: "never ended", paid: false })]);
  });

  test("a sprite that the database didn't take counts once, as a drawing that never ended", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      await start();
      setQuery(async () => Promise.reject(new Error("no answer")));
      await heard();
    } finally {
      vi.useRealTimers();
    }
    setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
    expect(await heard()).toEqual([]);
    await db.query("update sprite_runs set started = now() - interval '7 minutes'");
    await deleteExpired();
    expect(await heard()).toEqual([event("drawing failed", { at: "never ended", paid: false })]);
  });

  test.each<[string, () => unknown, () => Promise<Response>, string, object]>([
    ["the check's refusal", () => vi.stubEnv("CHECK_FAKE", "unsafe"), () => post(), "drawing refused", { by: "check" }],
    ["no photo", () => {}, () => post("not a photo"), "drawing refused", { by: "not a photo" }],
    ["too large a photo", () => {}, () => post(new Uint8Array(MAX_PHOTO_BYTES + 1)), "drawing refused", { by: "too large" }],
    ["a missing setting", () => vi.stubEnv("TYPESAFE_API_KEY", ""), () => post(), "drawing failed", { at: "settings" }],
    ["no database", () => setQuery(async () => Promise.reject(new Error("no answer"))), () => post(), "drawing failed", { at: "database" }],
    ["no check", () => vi.stubEnv("SPRITE_FAKE", ""), () => (vi.stubEnv("AI_GATEWAY_TOKEN", "set"), vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "site"), post()), "drawing failed", { at: "check" }],
    ["the photo limit", () => vi.stubEnv("DAILY_CHECKS", "0"), () => post(), "turned away", { limit: "photo limit" }],
    ["the daily cap", () => vi.stubEnv("DAILY_BUDGET_USD", "0"), () => post(), "turned away", { limit: "daily cap" }],
  ])("%s has an event of its own", async (_, given, send, name, how) => {
    given();
    await send();
    expect(await heard()).toEqual([event(name, how)]);
  });

  test("so have a used free sprite and too many failed drawings", async () => {
    await draw(undefined, HOME);
    await start(new Uint8Array(other), HOME);
    expect((await heard()).at(-1)).toEqual(event("turned away", { limit: "free sprite used" }));
    await buyer(1);
    await db.query("update credit_purchases set credits = 20");
    for (let i = 0; i < 10; i++) {
      await end((await (await paidStart()).json()).run, 0.1055, "refused");
      await forgetChecks();
    }
    drawings = [];
    expect((await paidStart()).status).toBe(429);
    expect((await heard()).at(-1)).toEqual(event("turned away", { limit: "failed drawings" }));
  });

  test("a saved sprite, a warning, and a request of another page or without a run's id say nothing", async () => {
    await draw();
    await heard();
    network.mockClear();
    expect((await post()).status).toBe(200);
    vi.stubEnv("CHECK_FAKE", "feet");
    expect(await start(new Uint8Array(other), AGAIN)).toHaveProperty("error"); // the browser's free sprite is used
    network.mockClear();
    drawings = [];
    newBrowser();
    expect(await start(new Uint8Array(other))).toHaveProperty("warning");
    expect((await post(undefined, { origin: "http://elsewhere" })).status).toBe(403);
    expect((await post(undefined, { "x-run": "drawing made" })).status).toBe(400);
    expect(await heard()).toEqual([]);
  });

  test("nothing of the visitor is in what is sent", async () => {
    await buyer(1);
    const run = randomUUID();
    await paidStart({ "x-run": run, "x-attempt": randomUUID(), "user-agent": "a browser", referer: "http://site/?email=ada@example.com" });
    await heard();
    const all = JSON.stringify(network.mock.calls);
    for (const secret of [run, jar.get(VISITOR_COOKIE)!, "203.0.113", "ada", "cs_live", "a browser", "data:", "x-attempt"]) expect(all).not.toContain(secret);
  });

  test.each<[string, () => Promise<Response>]>([
    ["no answer", () => Promise.reject(new Error("no answer"))],
    ["a refusal", async () => new Response(null, { status: 500 })],
  ])("%s costs no drawing", async (_, way) => {
    answer = way;
    const { run } = await start();
    await heard();
    expect(await look(run)).toMatchObject({ state: "done" });
    expect(consoleError.mock.calls).toEqual([["event not sent to PostHog"]]);
  });

  test("without the key nothing is sent or left for later", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "");
    await draw();
    await post("not a photo");
    expect(drawings).toEqual([]);
    expect(network).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });
});
