import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import CleanupPage from "@/app/cleanup/page";
import type { RawPicture } from "@/lib/cleanup-api";
import { favourites } from "@/lib/cleanup";
import { presetSettings } from "@/lib/cleanup-steps";
import { GET, POST, PUT } from "./route";

let host = "localhost:3000";
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host }) }));

// Stands in for uv and the script: notes how it was called and saves a result as the script would.
const UV = `#!${process.execPath}
const { appendFileSync, mkdirSync, writeFileSync } = require("node:fs");
const at = (name) => process.argv[process.argv.indexOf("--" + name) + 1];
appendFileSync(process.env.HOME + "/runs.jsonl", JSON.stringify({ env: Object.keys(process.env), raw: at("raw"), type: at("type") }) + "\\n");
if (at("raw").includes("broken")) process.exit(1);
mkdirSync(at("out"), { recursive: true });
writeFileSync(at("out") + "/sprite.png", "sprite");
writeFileSync(at("out") + "/found.json", JSON.stringify({ figure: [30, 70] }));
`;

let folder: string;
const runs = () => (readdirSync(folder).includes("runs.jsonl") ? readFileSync(join(folder, "runs.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
const list = async () => (await (await GET(new Request("http://site/api/cleanup", { headers: { host } }))).json()) as RawPicture[];
const see = (id: string) => GET(new Request(`http://site/api/cleanup?picture=${encodeURIComponent(id)}`, { headers: { host } }));
const clean = (picture: unknown, settings: unknown = presetSettings("light", "trainer"), origin = `http://${host}`) =>
  POST(new Request("http://site/api/cleanup", { method: "POST", body: JSON.stringify({ picture, settings }), headers: { host, origin } }));

const save = (kind: unknown, settings: unknown, origin = `http://${host}`) =>
  PUT(new Request("http://site/api/cleanup", { method: "PUT", body: JSON.stringify({ kind, settings }), headers: { host, origin } }));

function generate(id: string, time: string) {
  mkdirSync(join(folder, "generated/abc"), { recursive: true });
  writeFileSync(join(folder, `generated/abc/${id}-raw.png`), `raw ${id}`);
  writeFileSync(join(folder, `generated/abc/${id}.json`), JSON.stringify({ mode: "trainer", model: "openai/gpt-image-2.6-sunburst", time }));
}

beforeEach(() => {
  host = "localhost:3000";
  folder = mkdtempSync(join(tmpdir(), "sprites-"));
  for (const at of ["bin", "generated/calls", "model-test-1/raw", "private"]) mkdirSync(join(folder, at), { recursive: true });
  writeFileSync(join(folder, "bin/uv"), UV, { mode: 0o755 });
  writeFileSync(join(folder, "model-test-1/raw/01_flare_overworld_2.png"), "raw overworld");
  writeFileSync(join(folder, "model-test-1/raw/01_broken_trainer_1.png"), "raw broken");
  writeFileSync(join(folder, "private/secret.png"), "secret");
  writeFileSync(join(folder, "generated/abc-photo.jpg"), "photo");
  generate("20261227-040000-000001", "2026-12-27T04:00:00-05:00");
  vi.stubEnv("SPRITE_FOLDER", folder);
  vi.stubEnv("HOME", folder);
  vi.stubEnv("PATH", `${join(folder, "bin")}:${process.env.PATH}`);
  vi.stubEnv("AI_GATEWAY_TOKEN", "the-gateway-token");
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

test("the page and the route don't exist in production, or without the sprite folder", async () => {
  const page = () => CleanupPage({ searchParams: Promise.resolve({}) });
  await expect(page()).resolves.toBeTruthy();
  for (const [name, value] of [["NODE_ENV", "production"], ["SPRITE_FOLDER", ""]]) {
    vi.stubEnv(name, value);
    await expect(page()).rejects.toThrow("404");
    expect((await GET(new Request("http://site/api/cleanup", { headers: { host } }))).status).toBe(404);
    expect((await clean("generated/abc/20261227-040000-000001-raw")).status).toBe(404);
    expect((await save("trainer", presetSettings("light", "trainer"))).status).toBe(404);
    vi.stubEnv("NODE_ENV", "test");
  }
  expect(runs()).toEqual([]);
});

test("a picture made a moment ago is on the list, first", async () => {
  expect((await list()).map(({ id }) => id)).toHaveLength(3);
  generate("20261227-050000-000002", "2026-12-27T05:00:00-05:00");
  const [newest, older] = await list();
  expect(newest).toMatchObject({ id: "generated/abc/20261227-050000-000002-raw", kind: "trainer", model: "gpt-image-2.6-sunburst" });
  expect(older.id).toBe("generated/abc/20261227-040000-000001-raw");
  // A run that stopped before it wrote the result hides only its own picture.
  rmSync(join(folder, "generated/abc/20261227-050000-000002.json"));
  expect((await list()).map(({ id }) => id)).toContain(older.id);
  expect(await list()).toHaveLength(3);
});

test("only a picture on the list can be read or cleaned", async () => {
  expect(await (await see("model-test-1/raw/01_flare_overworld_2")).text()).toBe("raw overworld");
  for (const id of ["private/secret", "model-test-1/raw/../../private/secret", "generated/abc-photo", ""]) {
    expect((await see(id)).status).toBe(404);
    expect((await clean(id)).status).toBe(404);
  }
  expect(runs()).toEqual([]);
});

test("cleans once per picture and steps, without a key for any model", async () => {
  const id = "generated/abc/20261227-040000-000001-raw";
  const first = await (await clean(id)).json();
  expect(first).toEqual({ figure: [30, 70], sprite: `data:image/png;base64,${Buffer.from("sprite").toString("base64")}` });
  expect(await (await clean(id)).json()).toEqual(first);
  expect(runs()).toHaveLength(1);
  expect(runs()[0]).toMatchObject({ raw: join(folder, `${id}.png`), type: "trainer" });
  expect(runs()[0].env).not.toContain("AI_GATEWAY_TOKEN");
  await clean(id, presetSettings("full", "trainer"));
  expect(runs()).toHaveLength(2);
});

test("refuses other sites and settings out of range, and says when the script fails", async () => {
  const id = "generated/abc/20261227-040000-000001-raw";
  expect((await clean(id, undefined, "http://elsewhere")).status).toBe(403);
  expect((await clean(id, { ...presetSettings("full", "trainer"), most: 5000 })).status).toBe(400);
  expect(runs()).toEqual([]);
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await clean("model-test-1/raw/01_broken_trainer_1")).status).toBe(500);
});

test("a saved favourite replaces that sprite type's last one, and nothing else is saved", async () => {
  const mix = { ...presetSettings("light", "trainer"), colors: 12, limit: true };
  expect(await favourites()).toEqual({});
  expect((await save("trainer", mix, "http://elsewhere")).status).toBe(403);
  expect((await save("../trainer", mix)).status).toBe(400);
  expect((await save("trainer", { ...mix, colors: 5000 })).status).toBe(400);
  expect(await favourites()).toEqual({});
  expect((await save("trainer", mix)).status).toBe(200);
  expect((await save("overworld", presetSettings("full", "overworld"))).status).toBe(200);
  expect(await favourites()).toEqual({ trainer: mix, overworld: presetSettings("full", "overworld") });
  writeFileSync(join(folder, "cleanup-favourite-trainer.json"), "{");
  expect((await favourites()).trainer).toBeUndefined();
});

test("another site that points its name at this computer gets nothing", async () => {
  const id = "generated/abc/20261227-040000-000001-raw";
  for (host of ["evil.example:3000", "localhost.evil.example", "evil.example#localhost", ""]) {
    await expect(CleanupPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("404");
    expect((await GET(new Request("http://site/api/cleanup", { headers: { host } }))).status).toBe(404);
    expect((await see(id)).status).toBe(404);
    expect((await clean(id)).status).toBe(404);
    expect((await save("trainer", presetSettings("light", "trainer"))).status).toBe(404);
  }
  expect(runs()).toEqual([]);
  for (host of ["127.0.0.1:3000", "[::1]:3000", "dolphin.localhost:3000"]) expect((await see(id)).status).toBe(200);
});
