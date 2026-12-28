import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { sprites } from "./match";
import { setQuery } from "./match-store";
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
  await db.query("insert into drawing_pictures values ('sheet', 'examples'), ('9.3', 'grey 9.3'), ('2.1', 'grey 2.1')");
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  for (const name of ["TYPESAFE_API_KEY", "MATCH_ACCESS_CODE", "DATABASE_URL", "AI_GATEWAY_TOKEN"]) vi.stubEnv(name, "set");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "site.example");
  vi.stubEnv("PHOTO_FINGERPRINT_SECRET", "a value for tests, longer than 32 characters");
  vi.stubEnv("SPRITE_FAKE", "");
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
    expect(await hostedGenerator(photo, "front", "1")).toEqual({ problem: "failed", cost: expect.closeTo(0.0705, 6) });
  }
});

test("a mannequin that isn't loaded stops it before the paid picture, and the log says which", async () => {
  await db.query("delete from drawing_pictures where name = '9.3'");
  expect(await hostedGenerator(photo, "front", "1")).toEqual({ problem: "failed", cost: 0.0005 });
  expect(calls()).not.toContain("draw");
  expect(consoleError.mock.calls).toEqual([["sprite failed:", "the database lacks mannequin 9.3"]]);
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
