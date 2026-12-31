import { createHash } from "node:crypto";
import sharp from "sharp";
import { expect, test } from "vitest";
import { CANVASES, fakeSprite, type Shape } from "./fake-sprite";
import type { Size } from "./sprite-size";
import { grow, lay, type Pixels, SAVED, sticker, vector } from "./sticker";

const drawn = (size: Size, width: number, ...dots: [number, number][]) => {
  const grown = grow((x, y) => dots.some((dot) => dot[0] === x && dot[1] === y), size, width);
  const [wide, high] = [size.width + 2 * width, size.height + 2 * width];
  return Array.from({ length: high }, (_, y) => grown.slice(y * wide, (y + 1) * wide).map((on) => (on ? "#" : ".")).join(""));
};

test("one pixel gets an edge on every side, with stepped corners", () => {
  expect(drawn({ width: 1, height: 1 }, 1, [0, 0])).toEqual(["###", "###", "###"]);
  expect(drawn({ width: 1, height: 1 }, 2, [0, 0])).toEqual([".###.", "#####", "#####", "#####", ".###."]);
});

test("a pixel at the border doesn't wrap to the other side", () => {
  expect(drawn({ width: 3, height: 3 }, 1, [2, 1])).toEqual([".....", "..###", "..###", "..###", "....."]);
  expect(drawn({ width: 3, height: 1 }, 1, [2, 0])).toEqual(["..###", "..###", "..###"]);
  expect(drawn({ width: 1, height: 3 }, 1, [0, 2])).toEqual(["...", "...", "###", "###", "###"]);
});

/** A made-up sprite of 80 pixels a side, which touches two of its borders, in several colors and with a hole. */
const sprite = (): Pixels => {
  const data = new Uint8ClampedArray(80 * 80 * 4);
  for (let y = 0; y < 80; y++)
    for (let x = 0; x < 80; x++) {
      const on = (Math.abs(x - 40) < 12 && y > 10) || (y < 14 && x > 60) || (x + y) % 23 === 0;
      if (on && !(x === 40 && y === 40)) data.set([x * 3, y * 3, (x * y) % 256, 255], (y * 80 + x) * 4);
    }
  return { width: 80, height: 80, data };
};
/** The sticker as its PNG has it. */
const enlarge = (made: Pixels, times: number): Pixels => {
  const [width, height] = [made.width * times, made.height * times];
  const large = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  lay(large, { pixels: made, x: 0, y: 0, times });
  return large;
};
const SETTINGS = [0, 1, 2, 3].flatMap((stroke) => [true, false].map((shadow) => [stroke, shadow] as const));

/** One letter for each pixel: nothing, shadow, stroke or the sprite itself. */
const seen = ({ width, height, data }: Pixels) =>
  Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)].join()).map((color) => ({ "0,0,0,0": ".", "11,15,36,115": "s", "255,255,255,255": "o" })[color] ?? "#").join(""));

test("a sticker is the sprite, its stroke and a shadow two pixels right and down, with room for all of it", () => {
  const dot: Pixels = { width: 1, height: 1, data: new Uint8ClampedArray([200, 0, 0, 255]) };
  expect(seen(sticker(dot, 0, false))).toEqual(["#"]);
  expect(seen(sticker(dot, 1, false))).toEqual(["ooo", "o#o", "ooo"]);
  expect(seen(sticker(dot, 0, true))).toEqual([".....", ".....", "..#..", ".....", "....s"]);
  expect(seen(sticker(dot, 1, true))).toEqual([".......", ".......", "..ooo..", "..o#o..", "..oooss", "....sss", "....sss"]);
});

/** Its pixels, as the page reads them from a canvas. */
const read = async (shape: Shape): Promise<Pixels> => ({ ...CANVASES[shape], data: new Uint8ClampedArray(await sharp((await fakeSprite(shape)).sprite).ensureAlpha().raw().toBuffer()) });
/** A group with the least and the most around it is enough: the borders are what its size could cut off. */
const GROUPS = (["square", "wide", "tall", "large-wide", "large-square"] as const).flatMap((shape) => ([[0, false], [3, true]] as const).map(([stroke, shadow]) => [shape, stroke, shadow, () => read(shape)] as const));

test.each([...SETTINGS.map(([stroke, shadow]) => ["80 x 80", stroke, shadow, sprite] as const), ...GROUPS])("%s with stroke %i and shadow %s: both files show what the preview shows, all of it", async (_name, stroke, shadow, make) => {
  const whole = await make();
  const preview = sticker(whole, stroke, shadow);
  const room = stroke + (shadow ? 2 : 0);
  expect([preview.width, preview.height]).toEqual([whole.width + 2 * room, whole.height + 2 * room]);
  const at = (x: number, y: number) => ((y + room) * preview.width + x + room) * 4;
  const cut = Array.from({ length: whole.width * whole.height }, (_, i) => i).filter((i) => {
    const pixel = whole.data.subarray(i * 4, i * 4 + 4);
    return pixel[3] && pixel.some((value, part) => preview.data[at(i % whole.width, Math.floor(i / whole.width)) + part] !== value);
  });
  expect(cut).toEqual([]);

  const png = enlarge(preview, 10);
  expect([png.width, png.height]).toEqual([preview.width * 10, preview.height * 10]);
  const middles = preview.data.map((_, i) => {
    const [x, y] = [Math.floor(i / 4) % preview.width, Math.floor(i / 4 / preview.width)];
    return png.data[((y * 10 + 5) * png.width + x * 10 + 5) * 4 + (i % 4)];
  });
  expect(middles.findIndex((value, i) => value !== preview.data[i])).toBe(-1);

  const { data } = await sharp(Buffer.from(vector(preview, [{ pixels: preview, x: 0, y: 0, times: 1 }]).replace("<svg ", `<svg width="${preview.width}" height="${preview.height}" `))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const most = preview.data.reduce((worst, value, i) => Math.max(worst, Math.abs(value - data[i])), 0);
  expect(most).toBeLessThanOrEqual(3); // the shadow's color is rounded through its half light
});

test.each([["a broken number of the file's pixels", 5.37, 7.518], ["half a pixel more than a whole number", 10, 17.5]])("both files are the same where a pixel takes %s", async (_name, times, other) => {
  const made = sticker(sprite(), 1, false);
  const layers = [{ pixels: made, x: -12.4, y: 3.7, times }, { pixels: made, x: 201 - 3 * other, y: 40 - 3 * other, times: other }];
  const size = { width: 900, height: 800 };
  const png: Pixels = { ...size, data: new Uint8ClampedArray(size.width * size.height * 4) };
  for (const layer of layers) lay(png, layer);
  const svg = await sharp(Buffer.from(vector(size, layers).replace("<svg ", `<svg width="${size.width}" height="${size.height}" `))).ensureAlpha().raw().toBuffer();
  expect(png.data.findIndex((value, i) => value !== svg[i])).toBe(-1);
});

test("an 80 x 80 sprite saves as it did before sprites had other sizes", () => {
  const saved = SETTINGS.map(([stroke, shadow]) => {
    const made = sticker(sprite(), stroke, shadow);
    return createHash("sha256").update(enlarge(made, SAVED).data).update(vector(made, [{ pixels: made, x: 0, y: 0, times: 1 }]).replace(/<\/?g[^>]*>/g, "")).digest("hex").slice(0, 16);
  });
  // Taken from the code of commit a15eddb.
  expect(saved).toEqual(["456595c2c074e25a", "75ee7ed2ec052e79", "5893525bbcbdd3fc", "dc3e138f6898d712", "54ddbf59d79a839b", "16b01e4c6e6c5ca0", "51480281780fb0e7", "f8131ebff40a44f1"]);
});
