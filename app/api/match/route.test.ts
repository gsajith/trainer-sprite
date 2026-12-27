import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { unlock } from "@/app/match/actions";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import { MAX_UPLOAD_BYTES } from "@/lib/match-api";
import { setQuery } from "@/lib/match-store";
import { sprites } from "@/lib/match";
import { type Answers, QUESTIONS } from "@/lib/questions";
import { POST } from "./route";

const jar = new Map<string, string>();
let ip: string;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => jar.set(name, value),
  }),
  headers: async () => new Headers({ "x-forwarded-for": ip }),
}));
vi.mock("next/navigation", () => ({ redirect: () => null }));

const KEY = "the-secret-key";
const PHOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("the pixels of the photo")]);
const db = new PGlite();
const jev = vi.fn<typeof fetch>();
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

const ALL = sprites();
const like = (id: string): Answers => {
  const { people, build, pose } = ALL.find((sprite) => sprite.id === id)!;
  return { people: { [people]: 1 }, build: { [build]: 1 }, ...pose };
};

type Asked = { assets: object; questions: Record<string, { criteria?: object }> };
const asked = () => jev.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Asked);

/** Jev, looking at a person exactly like one sprite and sure about which to pick. */
const answered = (init: RequestInit | undefined, person = "9.3", pick = person) => {
  const { questions } = JSON.parse(String(init?.body)) as Asked;
  const choice = (probabilities: object) => ({ type: "choice", probabilities });
  const about = Object.entries(like(person)).map(([part, likely]) => [part, choice(likely)]);
  const answers = questions.pick ? { pick: choice({ [pick]: 1 }) } : Object.fromEntries(about);
  return Response.json({ answers, usage: { input_tokens: 10_000, output_tokens: 20 } });
};

const send = (body: BodyInit = new Uint8Array(PHOTO), from = "203.0.113.1", origin = "http://site") =>
  POST(new Request("http://site/api/match", { method: "POST", body, headers: { "x-forwarded-for": from, host: "site", origin } }));

const guess = (code: string) => {
  const form = new FormData();
  form.set("code", code);
  return unlock(null, form);
};

beforeEach(async () => {
  await db.exec(`drop table if exists reference_sprites, match_limits; ${readFileSync("db/match.sql", "utf8")}`);
  await db.query(
    `insert into reference_sprites (id, png, enlarged, kept)
     select id, convert_to(id, 'UTF8'), convert_to('big ' || id, 'UTF8'), true from unnest($1::text[]) as id`,
    [ALL.map(({ id }) => id)],
  );
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubEnv("TYPESAFE_API_KEY", KEY);
  vi.stubEnv("MATCH_ACCESS_CODE", "open-sesame");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("SPRITE_FOLDER", "");
  vi.stubGlobal("fetch", jev);
  jev.mockReset().mockImplementation(async (_, init) => answered(init));
  consoleError.mockClear();
  jar.clear();
  jar.set(ACCESS_COOKIE, accessToken());
  ip = "203.0.113.1";
});

afterEach(() => vi.unstubAllEnvs());

test("returns three sprites with reasons", async () => {
  const response = await send();
  expect(response.status).toBe(200);
  const { matches } = await response.json();
  expect(matches).toHaveLength(3);
  expect(matches[0]).toEqual({
    id: "9.3",
    pick: 100,
    alike: 100,
    reasons: ["Average build", "Arm out", "Hand on hip", "Standing", "Facing forward"],
    sprite: `data:image/png;base64,${Buffer.from("9.3").toString("base64")}`,
  });
});

test("refuses another page before spending or counting anything", async () => {
  for (const origin of ["http://evil.example", "http://site:8080", "null", ""])
    expect((await send(undefined, undefined, origin)).status).toBe(403);
  expect(jev).not.toHaveBeenCalled();
  expect((await db.query("select * from match_limits")).rows).toEqual([]);
});

test("Jev answers about the photo alone, then picks from a shortlist without pairs", async () => {
  await send();
  const [about, short] = asked();
  expect(Object.keys(about.questions)).toEqual(Object.keys(QUESTIONS));
  expect(Object.keys(about.assets)).toHaveLength(1);
  expect(Object.keys(short.questions)).toEqual(["pick"]);
  expect(Object.keys(short.questions.pick.criteria!)).toHaveLength(15);
  expect(Object.keys(short.assets)).toHaveLength(16);
  for (const { id } of ALL.filter(({ people }) => people !== "1"))
    expect(short.questions.pick.criteria).not.toHaveProperty([id]);
});

test("mannequins come along only while the local test flow is on", async () => {
  const folder = mkdtempSync(join(tmpdir(), "sprites-"));
  mkdirSync(join(folder, "style/mannequins-all/kept"), { recursive: true });
  writeFileSync(join(folder, "style/mannequins-all/kept/9.3.png"), "grey");
  vi.stubEnv("SPRITE_FOLDER", folder);
  const reply = await (await send()).json();
  expect(reply.matches[0].mannequin).toBe(`data:image/png;base64,${Buffer.from("grey").toString("base64")}`);
  expect(reply.testFlow).toMatchObject({ earlier: [], spentToday: 0 });

  vi.stubEnv("NODE_ENV", "production");
  const live = await (await send()).json();
  expect(Object.keys(live)).toEqual(["matches"]);
  expect(live.matches[0]).not.toHaveProperty("mannequin");
});

test("only kept sprites are picked from, and with none nothing is paid for", async () => {
  const kept = ["9.3", "2.2", "0.0", "4.0"];
  await db.query("update reference_sprites set kept = id = any($1)", [kept]);
  await send();
  expect(Object.keys(asked()[1].questions.pick.criteria!).sort()).toEqual([...kept].sort());

  await db.query("update reference_sprites set kept = false");
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows); // a new server
  jev.mockClear();
  expect((await send()).status).toBe(502);
  expect(jev).not.toHaveBeenCalled();
  expect(consoleError.mock.calls).toEqual([["match failed:", "the database has no kept sprites"]]);
});

test("without access nothing is read, counted or paid for", async () => {
  for (const token of [undefined, "wrong", "open-sesame"]) {
    if (token) jar.set(ACCESS_COOKIE, token);
    else jar.clear();
    expect((await send()).status).toBe(401);
  }
  expect(jev).not.toHaveBeenCalled();
  expect((await db.query("select * from match_limits")).rows).toEqual([]);
});

test("is off while a setting is missing", async () => {
  vi.stubEnv("MATCH_ACCESS_CODE", "");
  expect((await send()).status).toBe(503);
  expect(await guess("")).toMatch(/isn't set up/);
});

test("refuses files that are too large or not a photo, before paying", async () => {
  expect((await send(new Uint8Array(MAX_UPLOAD_BYTES + 1))).status).toBe(413);
  expect((await send("<svg/>")).status).toBe(415);
  expect((await send("")).status).toBe(415);
  expect(jev).not.toHaveBeenCalled();
});

test("requests at the same moment can't pass a visitor's limit, and others still can match", async () => {
  const statuses = await Promise.all(Array.from({ length: 25 }, () => send().then(({ status }) => status)));
  expect(statuses.filter((status) => status === 200)).toHaveLength(20);
  expect(statuses.filter((status) => status === 429)).toHaveLength(5);
  expect(jev).toHaveBeenCalledTimes(40);
  expect((await send(undefined, "203.0.113.2")).status).toBe(200);
});

test("addresses in one IPv6 network share a limit", async () => {
  for (let i = 1; i <= 20; i++) await send(undefined, `2001:db8:0:1::${i}`);
  expect((await send(undefined, "2001:0db8::1:9:9:9:9")).status).toBe(429);
  expect((await send(undefined, "2001:db8:0:2::1")).status).toBe(200);
});

test("an IPv4 address written as IPv6 is the same visitor", async () => {
  for (let i = 1; i <= 20; i++) await send(undefined, "203.0.113.9");
  expect((await send(undefined, "::ffff:203.0.113.9")).status).toBe(429);
});

test("everyone together has a daily limit", async () => {
  await db.query("insert into match_limits values ('match:everyone', now() - interval '2 hours', 500)");
  expect((await send()).status).toBe(429);
  expect(jev).not.toHaveBeenCalled();
});

test("a limit starts over once its window has passed", async () => {
  for (let i = 0; i < 20; i++) await send();
  expect((await send()).status).toBe(429);
  await db.query("update match_limits set since = now() - interval '61 minutes' where key <> 'match:everyone'");
  expect((await send()).status).toBe(200);
});

test("the photo is neither stored nor logged, and the key stays on the server", async () => {
  const replies = [await send()];
  const echo = `${KEY} ${PHOTO.toString("base64")}`;
  for (const status of [400, 401, 500]) {
    jev.mockImplementationOnce(async () => new Response(echo, { status }));
    replies.push(await send());
  }
  jev.mockRejectedValueOnce(new Error("network down"));
  replies.push(await send());
  expect(replies.map(({ status }) => status)).toEqual([200, 422, 502, 502, 502]);

  const limits = await db.query("select * from match_limits");
  const seen = JSON.stringify([
    limits.rows,
    consoleError.mock.calls,
    ...(await Promise.all(replies.map((reply) => reply.text()))),
  ]);
  for (const secret of [KEY, "203.0.113.1", PHOTO.toString("base64"), "the pixels"]) expect(seen).not.toContain(secret);
  // The only other table holds the sprites, one row each.
  expect((await db.query("select * from reference_sprites")).rows).toHaveLength(ALL.length);
});

test("a key pasted in with a line break isn't logged", async () => {
  vi.stubEnv("TYPESAFE_API_KEY", "broken\nkey");
  jar.set(ACCESS_COOKIE, accessToken());
  jev.mockImplementationOnce(async (_, init) => {
    new Headers(init?.headers); // throws, quoting the value, as the real fetch does
    return answered(init);
  });
  expect((await send()).status).toBe(502);
  expect(consoleError.mock.calls).toEqual([["match failed:", "TypeError"]]);
});

test("the log says when Jev refuses a photo and when a sprite isn't loaded", async () => {
  jev.mockImplementationOnce(async () => new Response("", { status: 400 }));
  expect((await send()).status).toBe(422);
  await db.query("delete from reference_sprites where id = '9.3'");
  expect((await send()).status).toBe(502);
  expect(consoleError.mock.calls).toEqual([
    ["match failed:", "Jev answered 400"],
    ["match failed:", "sprite 9.3 is missing from the database"],
  ]);
});

test("a visitor's hash goes once its day is over", async () => {
  await db.query("insert into match_limits values ('match:old-visitor', now() - interval '25 hours', 3)");
  await send();
  expect((await db.query("select 1 from match_limits where key = 'match:old-visitor'")).rows).toEqual([]);
});

test("the right code unlocks, and wrong guesses run out", async () => {
  jar.clear();
  expect(await guess("wrong")).toMatch(/isn't right/);
  expect(jar.size).toBe(0);
  await guess(" open-sesame ");
  expect((await send()).status).toBe(200);
  expect(jar.get(ACCESS_COOKIE)).not.toContain("open-sesame");

  jar.clear();
  for (let i = 0; i < 8; i++) await guess("wrong");
  expect(await guess("open-sesame")).toMatch(/Too many tries/);
  expect(jar.size).toBe(0);

  // An hour later the same address is still out, so it can't use up everyone's daily tries.
  await db.query("update match_limits set since = now() - interval '2 hours' where key like 'unlock:%'");
  expect(await guess("open-sesame")).toMatch(/Too many tries/);
});

test("guesses from many addresses run out too", async () => {
  await db.query("insert into match_limits values ('unlock:everyone', now(), 100)");
  jar.clear();
  expect(await guess("open-sesame")).toMatch(/Too many tries/);
});
