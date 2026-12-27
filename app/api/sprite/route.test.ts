import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import { setQuery } from "@/lib/match-store";
import { MAX_PHOTO_BYTES } from "@/lib/sprite-api";
import { POST } from "./route";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
}));

const db = new PGlite();
const network = vi.fn<typeof fetch>();
const log = vi.spyOn(console, "log").mockImplementation(() => {});
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
const photo = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#875" } }).jpeg().toBuffer();

const post = (body: BodyInit = new Uint8Array(photo), from = "203.0.113.1", origin = "http://site") =>
  POST(new Request("http://site/api/sprite", { method: "POST", body, headers: { "x-forwarded-for": from, host: "site", origin } }));
const used = async () => (await db.query<{ used: number }>("select used from match_limits where key = 'sprite:everyone'")).rows[0]?.used ?? 0;

beforeEach(async () => {
  await db.exec(`drop table if exists reference_sprites, match_limits, drawing_pictures; ${readFileSync("db/match.sql", "utf8")}`);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubEnv("TYPESAFE_API_KEY", "the-secret-key");
  vi.stubEnv("MATCH_ACCESS_CODE", "open-sesame");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("AI_GATEWAY_TOKEN", "");
  vi.stubEnv("SPRITE_FAKE", "1");
  vi.stubGlobal("fetch", network);
  network.mockClear();
  log.mockClear();
  consoleError.mockClear();
  jar.clear();
  jar.set(ACCESS_COOKIE, accessToken());
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled(); // no test here pays for anything
  vi.unstubAllEnvs();
});

test("a photo gives a sprite and its scaled copy, and the log says what it cost", async () => {
  const response = await post();
  expect(response.status).toBe(200);
  const { sprite, scaled } = await response.json();
  for (const [url, side] of [[sprite, 80], [scaled, 1024]])
    expect(await sharp(Buffer.from(url.replace("data:image/png;base64,", ""), "base64")).metadata()).toMatchObject({ format: "png", width: side, height: side });
  expect(log.mock.calls).toEqual([["sprite: made, $0.0000"]]);
});

test.each([
  ["no-person", 422],
  ["several-people", 422],
  ["refused", 422],
  ["failed", 502],
])("%s reaches the page", async (problem, status) => {
  vi.stubEnv("SPRITE_FAKE", problem);
  const response = await post();
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: problem });
});

test("without a provider key it says so, and nothing is called or counted", async () => {
  vi.stubEnv("SPRITE_FAKE", "");
  const response = await post();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "unavailable" });
  expect(await used()).toBe(0);
});

test("without the access code nothing is counted", async () => {
  jar.set(ACCESS_COOKIE, "open-sesame");
  expect((await post()).status).toBe(401);
  expect(await used()).toBe(0);
});

test("another page is refused before anything is counted", async () => {
  for (const origin of ["http://evil.example", "http://site:8080", "null", ""]) expect((await post(undefined, undefined, origin)).status).toBe(403);
  expect(await used()).toBe(0);
});

test("files that are too large or no photo are refused before they count", async () => {
  expect((await post(new Uint8Array(MAX_PHOTO_BYTES + 1))).status).toBe(413);
  expect((await post("<svg/>")).status).toBe(415);
  expect(await used()).toBe(0);
});

test("requests at the same moment can't pass a visitor's limit, and others still get a sprite", async () => {
  const statuses = await Promise.all(Array.from({ length: 12 }, () => post().then(({ status }) => status)));
  expect(statuses.filter((status) => status === 200)).toHaveLength(10);
  expect(statuses.filter((status) => status === 429)).toHaveLength(2);
  expect((await post(undefined, "203.0.113.2")).status).toBe(200);
});

test("everyone together has a daily limit", async () => {
  await db.query("insert into match_limits values ('sprite:everyone', now(), 25)");
  expect((await post()).status).toBe(429);
});

test("the photo is neither stored nor logged", async () => {
  await post();
  vi.stubEnv("SPRITE_FAKE", "failed");
  await post();
  const tables = await Promise.all(["match_limits", "reference_sprites", "drawing_pictures"].map((name) => db.query(`select * from ${name}`)));
  expect(tables.slice(1).flatMap(({ rows }) => rows)).toEqual([]);
  // One row for the visitor and one for everyone: a hash, a time and a count.
  expect(tables[0].rows).toEqual(["everyone", "[0-9a-f]{64}"].map((who) => ({ key: expect.stringMatching(new RegExp(`^sprite:${who}$`)), since: expect.any(Date), used: 2 })).reverse());
  expect([...log.mock.calls, ...consoleError.mock.calls].flat()).toEqual(["sprite: made, $0.0000", "sprite: failed, $0.0000"]);
});
