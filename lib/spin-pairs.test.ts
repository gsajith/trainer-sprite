import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { spinPairs } from "./spin-pairs";

let root = "";
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "spin-"));
  vi.stubEnv("SPIN_FOLDER", root);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true });
});
const fill = (name: string, example: string) => cpSync(`public/examples/${example}`, path.join(root, name), { recursive: true });

test("the pairs come from their folders: slots in their order, and the others by name", async () => {
  fill("yours", "hat");
  fill("slot-2", "coat");
  fill("reel-kick", "bob");
  const { landings, passing, problems } = await spinPairs();
  expect(landings.map(Boolean)).toEqual([false, true, false, true]);
  expect(passing.map(({ name }) => name)).toEqual(["kick"]);
  for (const { photo, sprite } of [landings[1]!, landings[3]!, passing[0]]) {
    expect(photo).toMatch(/^data:image\/jpeg;base64,/);
    expect(sprite).toMatch(/^data:image\/png;base64,/);
  }
  expect(landings[1]).not.toEqual(landings[3]);
  expect(problems).toEqual([]);
});

test("another set has its own slots in its own folder, and the same pairs pass by", async () => {
  fill("yours", "hat");
  fill("set-2/yours", "coat");
  fill("reel-kick", "bob");
  const [first, second, odd] = [await spinPairs(), await spinPairs("2"), await spinPairs("../set-2")];
  expect(second.landings.map(Boolean)).toEqual([false, false, false, true]);
  expect(second.landings[3]).not.toEqual(first.landings[3]);
  expect(second.passing).toEqual(first.passing);
  expect(odd).toEqual(first);
  expect((await spinPairs("3")).problems).toEqual(["set-3 isn't there"]);
});

test("a cropped photo.jpg goes before the whole photo.png beside it, which comes along when crop.json says where the crop is", async () => {
  fill("yours", "hat");
  const alone = (await spinPairs()).landings[3];
  writeFileSync(path.join(root, "yours", "photo.png"), await sharp({ create: { width: 40, height: 50, channels: 3, background: "red" } }).png().toBuffer());
  expect((await spinPairs()).landings[3]).toEqual(alone);
  writeFileSync(path.join(root, "yours", "crop.json"), '{ "left": 0.25, "top": 0.1, "width": 0.5 }');
  const cropped = (await spinPairs()).landings[3]!;
  expect(cropped).toEqual({ ...alone, whole: { left: 0.25, top: 0.1, width: 0.5, photo: expect.stringMatching(/^data:image\/jpeg;base64,/) } });
  const { width, height } = await sharp(Buffer.from(cropped.whole!.photo.split(",")[1], "base64")).metadata();
  expect([width, height]).toEqual([40, 50]);
});

test("a folder that isn't complete, or has the enlarged sprite, is left out and named", async () => {
  mkdirSync(path.join(root, "slot-1"));
  fill("slot-2", "coat");
  writeFileSync(path.join(root, "slot-2", "sprite.png"), await sharp({ create: { width: 860, height: 860, channels: 4, background: "red" } }).png().toBuffer());
  const { landings, problems } = await spinPairs();
  expect(landings).toEqual([null, null, null, null]);
  expect(problems.sort()).toEqual(["slot-1: no photo.jpg yet", "slot-2: the sprite is 860 x 860 png, and has to be the 80 x 80 png"]);
});

test("production reads no folder", async () => {
  fill("yours", "hat");
  vi.stubEnv("NODE_ENV", "production");
  expect(await spinPairs()).toMatchObject({ landings: [null, null, null, null], passing: [] });
});
