import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { unlock } from "@/app/match/actions";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import { MAX_UPLOAD_BYTES } from "@/lib/match-api";
import { setQuery } from "@/lib/match-store";
import { sprites } from "@/lib/match";
import { QUESTIONS } from "@/lib/questions";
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
const like = (id: string) => ALL.find((sprite) => sprite.id === id)!.traits;

type Asked = { assets: object; questions: Record<string, { instructions?: string; criteria?: object }> };
const asked = () => jev.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Asked);

/** Jev, looking at a person exactly like one sprite and sure about which to pick. */
const answered = (init: RequestInit | undefined, person = "9.3", pick = person) => {
  const { questions } = JSON.parse(String(init?.body)) as Asked;
  const choice = (probabilities: object) => ({ type: "choice", probabilities });
  const traits = Object.keys(QUESTIONS).filter((trait) => trait in questions);
  const answers = Object.fromEntries(traits.map((trait) => [trait, choice(like(person)[trait as keyof typeof QUESTIONS])]));
  if (questions.pick) answers.pick = choice({ [pick]: 1 });
  return Response.json({ answers, usage: { input_tokens: 10_000, output_tokens: 20 } });
};

const send = (body: BodyInit = new Uint8Array(PHOTO), from = "203.0.113.1", version = "a") =>
  POST(new Request(`http://site/api/match?version=${version}`, { method: "POST", body, headers: { "x-forwarded-for": from } }));

const guess = (code: string) => {
  const form = new FormData();
  form.set("code", code);
  return unlock(null, form);
};

beforeEach(async () => {
  await db.exec(`drop table if exists reference_sprites, match_limits; ${readFileSync("db/match.sql", "utf8")}`);
  await db.query(
    "insert into reference_sprites select id, convert_to(id, 'UTF8'), convert_to('big ' || id, 'UTF8') from unnest($1::text[]) as id",
    [ALL.map(({ id }) => id)],
  );
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubEnv("TYPESAFE_API_KEY", KEY);
  vi.stubEnv("MATCH_ACCESS_CODE", "open-sesame");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubGlobal("fetch", jev);
  jev.mockReset().mockImplementation(async (_, init) => answered(init));
  consoleError.mockClear();
  jar.clear();
  jar.set(ACCESS_COOKIE, accessToken());
  ip = "203.0.113.1";
});

afterEach(() => vi.unstubAllEnvs());

test.each([
  ["a", 1, 0.00021],
  ["b", 2, 0.00042],
  ["c", 1, 0.00021],
  ["d", 2, 0.00042],
])("version %s returns three sprites with reasons, and what %i call(s) cost", async (version, calls, dollars) => {
  vi.useFakeTimers({ now: new Date("2026-12-28"), toFake: ["Date"] });
  const response = await send(undefined, undefined, version);
  vi.useRealTimers();
  expect(response.status).toBe(200);
  const reply = await response.json();
  expect(reply.matches).toHaveLength(3);
  expect(reply.matches[0]).toMatchObject({
    id: "9.3",
    pick: 100,
    alike: 100,
    sprite: `data:image/png;base64,${Buffer.from("9.3").toString("base64")}`,
  });
  expect(reply.matches[0].reasons).toContain("Arm out");
  expect(reply.dollars).toBeCloseTo(dollars, 8);
  expect(jev).toHaveBeenCalledTimes(calls);
});

test("version A shows Jev every sprite, and version B only a shortlist without pairs", async () => {
  await send();
  await send(undefined, undefined, "b");
  const [all, traits, short] = asked();
  expect(Object.keys(all.questions.pick.criteria!)).toHaveLength(ALL.length);
  expect(Object.keys(all.assets)).toHaveLength(ALL.length + 1);
  expect(traits.questions).not.toHaveProperty("pick");
  expect(Object.keys(traits.assets)).toHaveLength(1);
  expect(Object.keys(short.questions.pick.criteria!)).toHaveLength(15);
  expect(Object.keys(short.assets)).toHaveLength(16);
  for (const { id } of ALL.filter(({ people }) => people !== "1"))
    expect(short.questions.pick.criteria).not.toHaveProperty([id]);
});

test("versions C and D ask about pose and build only", async () => {
  await send(undefined, undefined, "c");
  await send(undefined, undefined, "d");
  const [all, traits, short] = asked();
  const pose = ["build", "facing", "leftArm", "people", "rightArm", "stance"];
  expect(Object.keys(all.questions).sort()).toEqual([...pose, "pick"].sort());
  expect(Object.keys(traits.questions).sort()).toEqual(pose);
  expect(Object.keys(all.questions.pick.criteria!)).toHaveLength(ALL.length);
  expect(Object.keys(short.questions.pick.criteria!)).toHaveLength(15);
  for (const { questions } of [all, short]) expect(questions.pick.instructions).toMatch(/Ignore clothes, hair and accessories/);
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
  const statuses = await Promise.all(Array.from({ length: 65 }, () => send().then(({ status }) => status)));
  expect(statuses.filter((status) => status === 200)).toHaveLength(60);
  expect(statuses.filter((status) => status === 429)).toHaveLength(5);
  expect(jev).toHaveBeenCalledTimes(60);
  expect((await send(undefined, "203.0.113.2")).status).toBe(200);
});

test("addresses in one IPv6 network share a limit", async () => {
  for (let i = 1; i <= 60; i++) await send(undefined, `2001:db8:0:1::${i}`);
  expect((await send(undefined, "2001:0db8::1:9:9:9:9")).status).toBe(429);
  expect((await send(undefined, "2001:db8:0:2::1")).status).toBe(200);
});

test("everyone together has a daily limit", async () => {
  await db.query("insert into match_limits values ('match:everyone', now() - interval '2 hours', 500)");
  expect((await send()).status).toBe(429);
  expect(jev).not.toHaveBeenCalled();
});

test("a limit starts over once its window has passed", async () => {
  for (let i = 0; i < 60; i++) await send();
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
