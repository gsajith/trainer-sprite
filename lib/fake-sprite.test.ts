import sharp from "sharp";
import { expect, test } from "vitest";
import { CANVASES, fakeSprite, type Shape } from "./fake-sprite";
import { isGroup, spriteSize } from "./sprite-size";

const address = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
const pixels = async (png: Buffer) => new Uint32Array(new Uint8Array(await sharp(png).ensureAlpha().raw().toBuffer()).buffer);

test.each(Object.keys(CANVASES) as Shape[])("the %s sprite has its canvas's size, and its large copy is all of it in whole squares", async (shape) => {
  const { sprite, scaled } = await fakeSprite(shape);
  const { width, height } = CANVASES[shape];
  expect(spriteSize(address(sprite))).toEqual({ width, height });
  expect(spriteSize(address(scaled))).toEqual({ width: 1024, height: 1024 });

  const [small, large] = [await pixels(sprite), await pixels(scaled)];
  const times = Math.floor(1024 / Math.max(width, height));
  const [left, top] = [(1024 - width * times) / 2, (1024 - height * times) / 2];
  const wrong = large.findIndex((pixel, i) => {
    const [x, y] = [Math.floor(((i % 1024) - left) / times), Math.floor((Math.floor(i / 1024) - top) / times)];
    return pixel !== (x >= 0 && y >= 0 && x < width && y < height ? small[y * width + x] : 0);
  });
  expect(wrong).toBe(-1);
});

test.each((Object.keys(CANVASES) as Shape[]).filter((shape) => shape !== "person"))("the %s group reaches every border", async (shape) => {
  const { width, height } = CANVASES[shape];
  const { info } = await sharp((await fakeSprite(shape)).sprite).trim().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([width, height]);
});

test("only what is larger than one person's sprite is a group's", () => {
  const groups = (Object.keys(CANVASES) as Shape[]).filter((shape) => isGroup(CANVASES[shape]));
  expect(groups).toEqual(["square", "wide", "tall", "large-wide", "large-square", "large-tall", "large-upright"]);
  expect(isGroup({ width: 60, height: 96 })).toBe(true); // without its empty columns
});

test("what isn't a PNG has no size", () => {
  for (const sprite of ["", "data:,", "/examples/bob/sprite.png", `data:image/png;base64,${btoa("small")}`]) expect(spriteSize(sprite)).toEqual({ width: 0, height: 0 });
});
