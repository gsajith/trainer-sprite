import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import { setQuery } from "@/lib/match-store";
import { POST } from "./route";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
}));

// Stands in for uv and the script: notes how it was called, saves a result as the script would, and
// answers with it. The model "bytedance/seedream-5.5" is refused, and mannequin 6.6 crashes it.
const UV = `#!${process.execPath}
const { appendFileSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const at = (name) => process.argv[process.argv.indexOf("--" + name) + 1];
const home = at("folder") + "/generated/" + at("photo");
appendFileSync(at("folder") + "/runs.jsonl", JSON.stringify({ env: process.env, photo: readFileSync(0, "base64") }) + "\\n");
mkdirSync(home, { recursive: true });
if (at("mannequin") === "6.6") process.exit(1);
console.log("a line of the script's log");
if (at("model").startsWith("bytedance")) {
  console.log(JSON.stringify({ error: "The model answered 400: refused", cost: 0.0006 }));
} else {
  const id = "20261227-" + String(process.hrtime.bigint()).padStart(20, "0");
  writeFileSync(home + "/" + id + "-raw.png", "raw");
  writeFileSync(home + "/" + id + "-sprite.png", "sprite");
  const result = { id, mode: at("type"), model: at("model"), mannequin: at("mannequin"), cost: 0.0742, billed: true, seconds: 17, time: "2026-12-27T04:10:00-05:00", problem: null };
  writeFileSync(home + "/" + id + ".json", JSON.stringify(result));
  console.log(JSON.stringify({ id }));
}
`;

const PHOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("the pixels of the photo")]);
const SUNBURST = { mode: "trainer", model: "openai/gpt-image-2.6-sunburst", mannequin: "2.1" };
const db = new PGlite();
let folder: string;

const url = (data: string) => `data:image/png;base64,${Buffer.from(data).toString("base64")}`;
const send = (choice: Record<string, string> = SUNBURST, body: Uint8Array<ArrayBuffer> = new Uint8Array(PHOTO), from: Record<string, string> = { origin: "http://localhost" }) =>
  POST(new Request(`http://site/api/generate?${new URLSearchParams(choice)}`, { method: "POST", body, headers: { host: "localhost", "x-forwarded-for": "203.0.113.1", ...from } }));
const runs = () => {
  if (!readdirSync(folder).includes("runs.jsonl")) return [];
  return readFileSync(join(folder, "runs.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
};

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "sprites-"));
  for (const at of ["bin", "style/mannequins-all/kept", "style/mannequins-v2", "generated/calls"]) mkdirSync(join(folder, at), { recursive: true });
  writeFileSync(join(folder, "bin/uv"), UV, { mode: 0o755 });
  for (const id of ["2.1", "2.2", "6.6"]) writeFileSync(join(folder, `style/mannequins-all/kept/${id}.png`), `grey ${id}`);
  writeFileSync(join(folder, "style/mannequins-v2/overworld-1A.png"), "grey 1A");
  writeFileSync(join(folder, "style/mannequins-v2/overworld-1B.png"), "grey 1B");
  await db.exec(`drop table if exists reference_sprites, match_limits; ${readFileSync("db/match.sql", "utf8")}`);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubEnv("PATH", `${join(folder, "bin")}:${process.env.PATH}`);
  vi.stubEnv("TYPESAFE_API_KEY", "the-secret-key");
  vi.stubEnv("MATCH_ACCESS_CODE", "open-sesame");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("AI_GATEWAY_TOKEN", "the-gateway-token");
  vi.stubEnv("SPRITE_FOLDER", folder);
  vi.stubEnv("SPRITE_FAKE_PICTURE", "");
  jar.set(ACCESS_COOKIE, accessToken());
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

test("doesn't exist in production, or without the sprite folder", async () => {
  vi.stubEnv("NODE_ENV", "production");
  expect((await send()).status).toBe(404);
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SPRITE_FOLDER", "");
  expect((await send()).status).toBe(404);
  expect(runs()).toEqual([]);
});

test("one click makes one sprite, and saves it with the photo", async () => {
  const response = await send();
  expect(response.status).toBe(200);
  const { result, cached, expected } = await response.json();
  expect(cached).toBe(false);
  expect(result).toMatchObject({ ...SUNBURST, cost: 0.0742, raw: url("raw"), sprite: url("sprite"), mannequinPicture: url("grey 2.1") });
  expect(expected.overworld["bytedance/seedream-5.5"]).toBe(0.045);

  const [run, ...more] = runs();
  expect(more).toEqual([]);
  expect(run.photo).toBe(PHOTO.toString("base64"));
  expect(run.env.AI_GATEWAY_TOKEN).toBe("the-gateway-token");
  for (const name of ["DATABASE_URL", "TYPESAFE_API_KEY", "MATCH_ACCESS_CODE"]) expect(run.env).not.toHaveProperty(name);
});

test("the same photo and choices are free the second time, unless forced", async () => {
  const first = (await (await send()).json()).result;
  const again = await (await send()).json();
  expect(again).toMatchObject({ cached: true, result: { id: first.id, cost: 0.0742 } });
  expect(runs()).toHaveLength(1);
  expect((await db.query("select used from match_limits where key = 'generate:everyone'")).rows).toEqual([{ used: 1 }]);

  const forced = await (await send({ ...SUNBURST, force: "1" })).json();
  expect(forced.cached).toBe(false);
  expect(forced.result.id).not.toBe(first.id);
  await send({ ...SUNBURST, mannequin: "2.2" });
  await send(SUNBURST, new Uint8Array(Buffer.concat([PHOTO, Buffer.from("another")])));
  expect(runs()).toHaveLength(4);
  // The newest one is shown from then on.
  expect((await (await send()).json()).result.id).toBe(forced.result.id);
});

test("an overworld sprite always uses its own mannequin", async () => {
  const { result } = await (await send({ ...SUNBURST, mode: "overworld" })).json();
  expect(result).toMatchObject({ mannequin: "overworld-1A", mannequinPicture: url("grey 1A") });
});

test("a failed call shows the error and its cost, and isn't tried again", async () => {
  const response = await send({ ...SUNBURST, model: "bytedance/seedream-5.5" });
  expect(response.status).toBe(502);
  expect(await response.json()).toMatchObject({ error: "The model answered 400: refused", cost: 0.0006 });
  vi.spyOn(console, "error").mockImplementation(() => {});
  const crashed = await send({ ...SUNBURST, mannequin: "6.6" });
  expect(crashed.status).toBe(502);
  expect((await crashed.json()).cost).toBeNull();
  expect(runs()).toHaveLength(2);
});

test("refuses without access, and choices or photos it can't use, before anything is counted", async () => {
  for (const bad of [{ mode: "back" }, { model: "toString" }, { mannequin: "9.9" }, { mannequin: "overworld-1A" }, { mannequin: "overworld-1B" }, { mannequin: "../../bin/uv" }])
    expect((await send({ ...SUNBURST, ...bad })).status).toBe(400);
  expect((await send(SUNBURST, new Uint8Array(4_000_001))).status).toBe(415);
  for (const from of [{ origin: "http://localhost:8080" }, { origin: "null" }, {}]) // another port, a sandboxed page, not a browser
    expect((await send(SUNBURST, undefined, from as Record<string, string>)).status).toBe(403);
  jar.clear();
  expect((await send()).status).toBe(401);
  expect(runs()).toEqual([]);
  expect((await db.query("select * from match_limits")).rows).toEqual([]);
});

test("10 an hour and 30 a day, counted before the run", async () => {
  await db.query("insert into match_limits values ('generate:everyone', now() - interval '2 hours', 19)");
  const statuses = await Promise.all(Array.from({ length: 12 }, () => send({ ...SUNBURST, force: "1" }).then(({ status }) => status)));
  expect(statuses.filter((status) => status === 200)).toHaveLength(10);
  expect(runs()).toHaveLength(10);
  await db.query("update match_limits set since = now() - interval '61 minutes' where key <> 'generate:everyone'");
  expect((await send({ ...SUNBURST, force: "1" })).status).toBe(200);
  expect((await send({ ...SUNBURST, force: "1" })).status).toBe(429);
});

test("shows the last billed price and today's total", async () => {
  const today = new Date().toLocaleDateString("sv-SE");
  mkdirSync(join(folder, "generated/calls", today));
  writeFileSync(join(folder, "generated/calls", today, "spent.json"), "0.25");
  writeFileSync(join(folder, "generated/calls/prices.json"), JSON.stringify({ "trainer openai/gpt-image-2.6-flare": 0.08 }));
  const { spentToday, expected } = await (await send()).json();
  expect(spentToday).toBe(0.25);
  expect(expected.trainer).toMatchObject({ "openai/gpt-image-2.6-flare": 0.08, "openai/gpt-image-2.6-sunburst": 0.075 });
});
