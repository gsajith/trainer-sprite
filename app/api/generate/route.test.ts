import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import { POST } from "./route";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
}));

// Stands in for uv and the script: notes how it was called, saves a result as the script would, and
// answers with it. The model "bytedance/seedream-5.5" is refused, mannequin 6.6 crashes it, and 6.7 is billed more than was held. The
// local model's script gets no --model, and says the PC is busy for mannequin 2.2.
const UV = `#!${process.execPath}
const { appendFileSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const at = (name) => process.argv[process.argv.indexOf("--" + name) + 1];
const home = at("folder") + "/generated/" + at("photo");
const local = process.argv.includes("scripts/spike/one_local.py");
appendFileSync(at("folder") + "/runs.jsonl", JSON.stringify({ local, env: process.env, photo: readFileSync(0, "base64") }) + "\\n");
mkdirSync(home, { recursive: true });
if (at("mannequin") === "6.6") process.exit(1);
console.log("a line of the script's log");
if (at("mannequin") === "6.7") {
  console.log(JSON.stringify({ error: "OVER THE HOLD: billed $0.12, held $0.1", cost: 0.1206 }));
  process.exitCode = 1;
} else if (local && at("mannequin") === "2.2") {
  console.log(JSON.stringify({ error: "The PC can't draw right now.", cost: 0, busy: true }));
} else if (!local && at("model").startsWith("bytedance")) {
  console.log(JSON.stringify({ error: "The model answered 400: refused", cost: 0.0006 }));
} else {
  const id = "20261227-" + String(process.hrtime.bigint()).padStart(20, "0");
  writeFileSync(home + "/" + id + "-raw.png", "raw");
  writeFileSync(home + "/" + id + "-sprite.png", "sprite");
  const result = { id, mode: local ? "trainer" : at("type"), model: local ? "local" : at("model"), way: local ? at("way") : undefined, mannequin: at("mannequin"), cost: local ? 0 : 0.0742, billed: true, seconds: 17, time: "2026-12-27T04:10:00-05:00", problem: null };
  writeFileSync(home + "/" + id + ".json", JSON.stringify(result));
  console.log(JSON.stringify({ id }));
}
`;

const PHOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("the pixels of the photo")]);
const SUNBURST = { mode: "trainer", model: "openai/gpt-image-2.6-sunburst", mannequin: "2.1" };
let folder: string;

const url = (data: string) => `data:image/png;base64,${Buffer.from(data).toString("base64")}`;
const send = (choice: Record<string, string> = SUNBURST, body: Uint8Array<ArrayBuffer> = new Uint8Array(PHOTO), from: Record<string, string> = { origin: "http://localhost" }) =>
  POST(new Request(`http://site/api/generate?${new URLSearchParams(choice)}`, { method: "POST", body, headers: { host: "localhost", "x-forwarded-for": "203.0.113.1", ...from } }));
const runs = () => {
  if (!readdirSync(folder).includes("runs.jsonl")) return [];
  return readFileSync(join(folder, "runs.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "sprites-"));
  for (const at of ["bin", "style/mannequins-all/kept", "style/mannequins-v2", "generated/calls"]) mkdirSync(join(folder, at), { recursive: true });
  writeFileSync(join(folder, "bin/uv"), UV, { mode: 0o755 });
  for (const id of ["2.1", "2.2", "4.5", "6.6", "6.7"]) writeFileSync(join(folder, `style/mannequins-all/kept/${id}.png`), `grey ${id}`);
  writeFileSync(join(folder, "style/mannequins-v2/overworld-1A.png"), "grey 1A");
  writeFileSync(join(folder, "style/mannequins-v2/overworld-1B.png"), "grey 1B");
  vi.stubEnv("PATH", `${join(folder, "bin")}:${process.env.PATH}`);
  vi.stubEnv("TYPESAFE_API_KEY", "the-secret-key");
  vi.stubEnv("MATCH_ACCESS_CODE", "open-sesame");
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("AI_GATEWAY_TOKEN", "the-gateway-token");
  vi.stubEnv("SPRITE_FOLDER", folder);
  vi.stubEnv("SPRITE_FAKE_PICTURE", "");
  vi.stubEnv("LOCAL_SPRITE_COMMAND", "/the/command");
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

test("without the access cookie nothing is generated", async () => {
  jar.clear();
  expect((await send()).status).toBe(401);
  expect(runs()).toEqual([]);
});

test("answers only to a localhost name, even when the origin matches", async () => {
  expect((await send(SUNBURST, undefined, { host: "evil.example", origin: "http://evil.example" })).status).toBe(404);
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

test("the local model has its own cache and costs nothing", async () => {
  const LOCAL = { ...SUNBURST, model: "local", way: "I" };
  const hosted = (await (await send()).json()).result;
  const { result, cached } = await (await send(LOCAL)).json();
  expect(cached).toBe(false);
  expect(result).toMatchObject({ ...LOCAL, cost: 0, raw: url("raw"), sprite: url("sprite") });
  expect((await (await send(LOCAL)).json()).result.id).toBe(result.id);
  expect((await (await send()).json()).result.id).toBe(hosted.id);
  expect(runs().map(({ local }) => local)).toEqual([false, true]);

  expect((await (await send({ ...LOCAL, force: "1" })).json()).result.id).not.toBe(result.id);
  expect((await (await send()).json()).result.id).toBe(hosted.id);
  expect(runs().map(({ local }) => local)).toEqual([false, true, true]);

  // It draws on the owner's PC, so it gets the command and not the key that pays.
  expect(runs()[1].env.LOCAL_SPRITE_COMMAND).toBe("/the/command");
  expect(runs()[1].env).not.toHaveProperty("AI_GATEWAY_TOKEN");
  expect(runs()[0].env).not.toHaveProperty("LOCAL_SPRITE_COMMAND");
});

test("each way of using the photo has its own cache", async () => {
  const LOCAL = { ...SUNBURST, model: "local" };
  const first = (await (await send({ ...LOCAL, way: "I" })).json()).result;
  expect((await (await send({ ...LOCAL, way: "I" })).json()).result.id).toBe(first.id);
  const other = (await (await send({ ...LOCAL, way: "E" })).json()).result;
  expect(other).toMatchObject({ way: "E", mannequin: "2.1" });
  expect(other.id).not.toBe(first.id);
  expect((await (await send({ ...LOCAL, way: "I" })).json()).result.id).toBe(first.id);
  expect(runs()).toHaveLength(2);
  expect((await send({ ...LOCAL, way: "toString" })).status).toBe(400);
});

test("the default way starts from the plain mannequin, whatever the match", async () => {
  const LOCAL = { ...SUNBURST, model: "local" };
  const first = (await (await send(LOCAL)).json()).result; // a page from before the ways names none
  expect(first).toMatchObject({ way: "K", mannequin: "4.5" });
  expect((await (await send({ ...LOCAL, mannequin: "2.2", way: "K" })).json()).result.id).toBe(first.id);
  // The one before it can still be picked, and has its own cache.
  const older = (await (await send({ ...LOCAL, way: "J" })).json()).result;
  expect(older).toMatchObject({ way: "J", mannequin: "4.5" });
  expect(older.id).not.toBe(first.id);
  // The hosted model keeps the matched one, even when the page sends a way along.
  expect((await (await send({ ...SUNBURST, way: "K" })).json()).result.mannequin).toBe("2.1");
});

test("the page hears why the local model drew nothing", async () => {
  const response = await send({ ...SUNBURST, model: "local", mannequin: "2.2", way: "I" });
  expect(response.status).toBe(502);
  expect(await response.json()).toMatchObject({ error: "The PC can't draw right now.", cost: 0, busy: true });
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

test("the page hears of a bill over what was held, though the script exits 1", async () => {
  const response = await send({ ...SUNBURST, mannequin: "6.7" });
  expect(response.status).toBe(502);
  expect(await response.json()).toMatchObject({ error: "OVER THE HOLD: billed $0.12, held $0.1", cost: 0.1206 });
});

test("refuses without access, and choices or photos it can't use, before anything runs", async () => {
  for (const bad of [{ mode: "back" }, { mode: "overworld", model: "local" }, { model: "toString" }, { mannequin: "9.9" }, { mannequin: "overworld-1A" }, { mannequin: "overworld-1B" }, { mannequin: "../../bin/uv" }])
    expect((await send({ ...SUNBURST, ...bad })).status).toBe(400);
  expect((await send(SUNBURST, new Uint8Array(4_000_001))).status).toBe(415);
  for (const from of [{ origin: "http://localhost:8080" }, { origin: "null" }, {}]) // another port, a sandboxed page, not a browser
    expect((await send(SUNBURST, undefined, from as Record<string, string>)).status).toBe(403);
  jar.clear();
  expect((await send()).status).toBe(401);
  expect(runs()).toEqual([]);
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

test("a run with a fake picture doesn't ask the local model", async () => {
  vi.stubEnv("SPRITE_FAKE_PICTURE", "/a/picture.png");
  const response = await send({ ...SUNBURST, model: "local" });
  expect(response.status).toBe(502);
  expect(await response.json()).toMatchObject({ error: expect.stringContaining("SPRITE_FAKE_PICTURE"), cost: 0 });
  expect(runs()).toEqual([]);
});
