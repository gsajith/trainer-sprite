import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { sprites } from "./match";
import { setQuery } from "./match-store";
import type { People } from "./photo-check";
import { fakeGenerator, hostedGenerator, siteGenerator } from "./sprite-generator";

const photo = Buffer.from("the pixels of the photo");
const db = new PGlite();
const send = vi.fn<typeof fetch>();
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
const ALL = sprites();
const person = ALL.find(({ id }) => id === "9.3")!;

/** What each service answers. A test changes the one it is about. */
let people: string;
let services: Record<"draw" | "finish", () => Response>;
const calls = () => send.mock.calls.map(([url]) => String(url).split("/").at(-1));

beforeEach(async () => {
  await db.exec(`drop table if exists reference_sprites, match_limits, drawing_pictures; ${readFileSync("db/match.sql", "utf8")}`);
  await db.query(
    `insert into reference_sprites (id, png, enlarged, kept)
     select id, convert_to(id, 'UTF8'), convert_to(id, 'UTF8'), true from unnest($1::text[]) as id`,
    [ALL.map(({ id }) => id)],
  );
  await db.query("insert into drawing_pictures values ('sheet', 'examples'), ('9.3', 'grey 9.3'), ('2.1', 'grey 2.1'), ('adult', 'grey adult')");
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  for (const name of ["TYPESAFE_API_KEY", "MATCH_ACCESS_CODE", "DATABASE_URL", "AI_GATEWAY_TOKEN"]) vi.stubEnv(name, "set");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "site.example");
  vi.stubEnv("PHOTO_FINGERPRINT_SECRET", "a value for tests, longer than 32 characters");
  vi.stubEnv("SPRITE_FAKE", "");
  vi.stubEnv("GROUP_SPRITES", "");
  people = "1";
  services = {
    draw: () => Response.json({ raw: btoa("raw"), cost: 0.07 }),
    finish: () => Response.json({ sprite: btoa("small"), scaled: btoa("big"), figure: [40, 76], problem: null }),
  };
  send.mockReset().mockImplementation(async (url, init) => {
    const service = String(url).split("/").at(-1)!;
    if (service === "draw" || service === "finish") return services[service]();
    const { questions } = JSON.parse(String(init?.body)) as { questions: object };
    const likely = { people: { [people]: 1 }, build: { [person.build]: 1 }, ...person.pose };
    const choices = Object.entries("pick" in questions ? { pick: { "9.3": 1 } } : likely);
    return Response.json({ answers: Object.fromEntries(choices.map(([name, probabilities]) => [name, { probabilities }])) });
  });
  vi.stubGlobal("fetch", send);
  consoleError.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

test("a photo of one person becomes a sprite, drawn with the matched mannequin, and says what it cost", async () => {
  expect(await hostedGenerator(photo, "front", "1")).toEqual({ sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost: expect.closeTo(0.0705, 6) });
  expect(calls()).toEqual(["systemone", "systemone", "draw", "finish"]);
  const drawn = JSON.parse(Buffer.from(send.mock.calls[2][1]!.body as Uint8Array).toString());
  expect(drawn).toMatchObject({ photo: photo.toString("base64"), sheet: btoa("examples"), mannequin: btoa("grey 9.3") });
  expect(Buffer.from(send.mock.calls[3][1]!.body as Uint8Array).toString()).toBe("raw");
});

test("without a person nothing is drawn", async () => {
  people = "0";
  expect(await hostedGenerator(photo, "front", "1")).toEqual({ problem: "refused", cost: 0.00025 });
  expect(calls()).toEqual(["systemone"]);
});

// The visitor has been warned by now, and a passer-by counts here too.
test.each(["2", "more"])("with %s people one is drawn, and no sprite of two is considered", async (count) => {
  people = count;
  expect(await hostedGenerator(photo, "front", "1")).toHaveProperty("sprite");
  const { questions } = JSON.parse(String(send.mock.calls[1][1]!.body)) as { questions: { pick: { criteria: object } } };
  const pairs = ALL.filter((sprite) => sprite.people !== "1").map(({ id }) => id);
  expect(pairs).not.toHaveLength(0);
  for (const id of Object.keys(questions.pick.criteria)) expect(pairs).not.toContain(id);
});

/** The number of people that the finish step hears each time, null for one. */
const finishedFor = () => send.mock.calls.filter(([url]) => String(url).endsWith("/finish")).map(([, init]) => new Headers(init!.headers).get("X-People"));
/** Everything that was sent, as text. */
const sent = () => send.mock.calls.map(([url, init]) => [String(url), JSON.stringify(init!.headers), typeof init?.body === "string" ? init.body : Buffer.from(init!.body as Uint8Array).toString()]);

test.each<[People, number, string]>([["2", 2, "2"], ["3", 3, "3"], ["4", 4, "4"]])("with the setting on, the drawing and the finish step hear that there are %s people, and nothing is matched", async (count, drawn, finished) => {
  vi.stubEnv("GROUP_SPRITES", "1");
  expect(await hostedGenerator(photo, "front", count)).toEqual({ sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost: 0.07 });
  const [[drawUrl, , asked], [, , raw]] = sent();
  expect(drawUrl).toBe("https://site.example/api/draw");
  expect(JSON.parse(asked)).toMatchObject({ people: drawn, photo: photo.toString("base64"), sheet: btoa("examples"), mannequin: btoa("grey adult") });
  expect([finishedFor(), raw]).toEqual([[finished], "raw"]);
  expect(calls()).toHaveLength(2);
});

// Never under five: the finish step has less room for figures in a small group, and the drawing step's number can be too low.
test.each([[5, 5], [21, 21], [100, 100], [3, 5], [undefined, 5]])("with the setting on, of five or more the drawing step counts %s, and the finish step hears %s", async (counted, finished) => {
  vi.stubEnv("GROUP_SPRITES", "1");
  services.draw = () => Response.json({ raw: btoa("raw"), cost: 0.08, people: counted });
  expect(await hostedGenerator(photo, "front", "more")).toMatchObject({ sprite: Buffer.from("small"), cost: 0.08 });
  expect(JSON.parse(sent()[0][2])).toMatchObject({ people: "more", mannequin: btoa("grey adult") });
  expect(finishedFor()).toEqual([String(finished)]);
});

test("one person is drawn and finished with the same requests whether the setting is on or off, and off that goes for every photo", async () => {
  const asked: unknown[] = [];
  for (const [setting, count] of [["", "1"], ["1", "1"], ["", "3"], ["", "more"]] as const) {
    send.mockClear();
    vi.stubEnv("GROUP_SPRITES", setting);
    await hostedGenerator(photo, "front", count);
    asked.push(sent());
  }
  expect(asked[0]).toHaveLength(4);
  for (const other of asked.slice(1)) expect(other).toEqual(asked[0]);
});

// lib/checked.ts leaves the count out of the log for the same reason: the host's log has the visitor's address beside it.
test("no address that is called tells how many people a photo shows", async () => {
  await hostedGenerator(photo, "front", "1");
  const alone = new Set(sent().map(([url]) => url));
  vi.stubEnv("GROUP_SPRITES", "1");
  for (const count of ["2", "4", "more"] as const) {
    send.mockClear();
    await hostedGenerator(photo, "front", count);
    for (const [url] of sent()) expect(alone).toContain(url);
  }
});

test("a group whose drawing or cleanup fails says so with its cost, and a busy finish step hears the number again", async () => {
  vi.stubEnv("GROUP_SPRITES", "1");
  const works = services.finish;
  services.finish = vi.fn(works).mockImplementationOnce(() => Response.json({ error: "busy" }, { status: 503 }));
  expect(await hostedGenerator(photo, "front", "3")).toHaveProperty("sprite");
  expect([calls(), finishedFor()]).toEqual([["draw", "finish", "finish"], ["3", "3"]]);
  services.finish = () => Response.json({ error: "no figure in the picture" }, { status: 422 });
  expect(await hostedGenerator(photo, "front", "3")).toEqual({ problem: "failed", cost: 0.07, at: "finish" });
  services.draw = () => Response.json({ error: "refused", cost: 0.0006 }, { status: 502 });
  expect(await hostedGenerator(photo, "front", "3")).toEqual({ problem: "refused", cost: 0.0006 });
  await db.query("delete from drawing_pictures where name = 'adult'");
  expect(await hostedGenerator(photo, "front", "3")).toEqual({ problem: "failed", cost: 0, at: "drawing" });
});

test("a refusal says so, with its cost", async () => {
  services.draw = () => Response.json({ error: "refused", cost: 0.0006 }, { status: 502 });
  expect(await hostedGenerator(photo, "front", "1")).toEqual({ problem: "refused", cost: expect.closeTo(0.0011, 6) });
  expect(calls()).not.toContain("finish");
});

test("a paid picture gets a second try at a busy finish step, and still counts when it can't become a sprite", async () => {
  const busy = () => Response.json({ error: "busy" }, { status: 503 });
  const works = services.finish;
  services.finish = vi.fn(works).mockImplementationOnce(busy);
  expect(await hostedGenerator(photo, "front", "1")).toHaveProperty("sprite");
  expect(calls().filter((name) => name === "draw")).toHaveLength(1);

  for (const answer of [busy, () => Response.json({ error: "no figure in the picture" }, { status: 422 })]) {
    services.finish = answer;
    expect(await hostedGenerator(photo, "front", "1")).toEqual({ problem: "failed", cost: expect.closeTo(0.0705, 6), at: "finish" });
  }
});

test("a mannequin that isn't loaded stops it before the paid picture, and the log says which", async () => {
  await db.query("delete from drawing_pictures where name = '9.3'");
  expect(await hostedGenerator(photo, "front", "1")).toEqual({ problem: "failed", cost: 0.0005, at: "drawing" });
  expect(calls()).not.toContain("draw");
  expect(consoleError.mock.calls).toEqual([["sprite failed:", "the database lacks mannequin 9.3"]]);
});

/** The example sheet that each drawing step got. */
const sheets = () => sent().filter(([url]) => url.endsWith("/draw")).map(([, , body]) => JSON.parse(body).sheet);

test("the example sheet is read once for all drawings, also for two that start together", async () => {
  const asked: unknown[] = [];
  setQuery(async (text, values) => {
    if (text.includes("drawing_pictures")) asked.push(...values.flat());
    return (await db.query<Record<string, unknown>>(text, values)).rows;
  });
  await Promise.all([hostedGenerator(photo, "front", "1"), hostedGenerator(photo, "front", "1")]);
  await hostedGenerator(photo, "front", "1");
  expect(sheets()).toEqual(Array(3).fill(btoa("examples")));
  expect(asked.toSorted()).toEqual(["9.3", "9.3", "9.3", "sheet"]);
});

test("a failed read of the example sheet, or a missing one, fails that drawing only", async () => {
  let down = true;
  setQuery(async (text, values) => {
    if (down && values.flat().includes("sheet")) throw new Error("the database is down");
    return (await db.query<Record<string, unknown>>(text, values)).rows;
  });
  expect(await hostedGenerator(photo, "front", "1")).toHaveProperty("problem", "failed");
  down = false;
  await db.query("delete from drawing_pictures where name = 'sheet'");
  expect(await hostedGenerator(photo, "front", "1")).toHaveProperty("problem", "failed");
  expect(consoleError).toHaveBeenLastCalledWith("sprite failed:", "the database lacks the example sheet");
  await db.query("insert into drawing_pictures values ('sheet', 'examples')");
  expect(await hostedGenerator(photo, "front", "1")).toHaveProperty("sprite");
  expect(sheets()).toEqual([btoa("examples")]);
});

test("the site has a generator only with its own provider key, and never a fake one in production", () => {
  expect(siteGenerator()).toBe(hostedGenerator);
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", ""); // where the Python functions are
  expect(siteGenerator()).toBeUndefined();
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "site.example");
  vi.stubEnv("SPRITE_FAKE", "1");
  expect(siteGenerator()).toBe(fakeGenerator);
  vi.stubEnv("AI_GATEWAY_TOKEN", "");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL_OIDC_TOKEN", "every deployment has one");
  expect(siteGenerator()).toBeUndefined();
});

test("the fake generator draws a group when it is told which shape", async () => {
  vi.stubEnv("SPRITE_FAKE", "wide");
  const made = await fakeGenerator(photo, "front", "1");
  if ("problem" in made) throw new Error(made.problem);
  expect(await sharp(made.sprite).metadata()).toMatchObject({ width: 144, height: 96 });
});

test("the fake sprite keeps the rules of a real one", async () => {
  const made = await fakeGenerator(photo, "front", "1");
  if ("problem" in made) throw new Error(made.problem);
  const { data, info } = await sharp(made.sprite).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([80, 80]);
  const pixels = new Set(Array.from({ length: 6400 }, (_, i) => data.readUInt32BE(i * 4)));
  expect(pixels.size).toBeLessThanOrEqual(17);
  expect(await sharp(made.scaled).metadata()).toMatchObject({ width: 1024, height: 1024 });
});
