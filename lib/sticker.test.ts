import sharp from "sharp";
import { expect, test } from "vitest";
import { enlarge, grow, type Pixels, sticker, vector } from "./sticker";

const drawn = (size: number, width: number, ...dots: [number, number][]) => {
  const grown = grow((x, y) => dots.some((dot) => dot[0] === x && dot[1] === y), size, width);
  const wide = size + 2 * width;
  return Array.from({ length: wide }, (_, y) => grown.slice(y * wide, (y + 1) * wide).map((on) => (on ? "#" : ".")).join(""));
};

test("one pixel gets an edge on every side, with stepped corners", () => {
  expect(drawn(1, 1, [0, 0])).toEqual(["###", "###", "###"]);
  expect(drawn(1, 2, [0, 0])).toEqual([".###.", "#####", "#####", "#####", ".###."]);
});

test("a pixel at the border doesn't wrap to the other side", () => {
  expect(drawn(3, 1, [2, 1])).toEqual([".....", "..###", "..###", "..###", "....."]);
});

/** A made-up sprite of 80 pixels a side, which touches two of its borders, in several colors and with a hole. */
const sprite = (): Pixels => {
  const data = new Uint8ClampedArray(80 * 80 * 4);
  for (let y = 0; y < 80; y++)
    for (let x = 0; x < 80; x++) {
      const on = (Math.abs(x - 40) < 12 && y > 10) || (y < 14 && x > 60) || (x + y) % 23 === 0;
      if (on && !(x === 40 && y === 40)) data.set([x * 3, y * 3, (x * y) % 256, 255], (y * 80 + x) * 4);
    }
  return { side: 80, data };
};
const SETTINGS = [0, 1, 2, 3].flatMap((stroke) => [true, false].map((shadow) => [stroke, shadow] as const));

/** One letter for each pixel: nothing, shadow, stroke or the sprite itself. */
const seen = ({ side, data }: Pixels) =>
  Array.from({ length: side }, (_, y) => Array.from({ length: side }, (_, x) => [...data.subarray((y * side + x) * 4, (y * side + x) * 4 + 4)].join()).map((color) => ({ "0,0,0,0": ".", "11,15,36,115": "s", "255,255,255,255": "o" })[color] ?? "#").join(""));

test("a sticker is the sprite, its stroke and a shadow two pixels right and down, with room for all of it", () => {
  const dot: Pixels = { side: 1, data: new Uint8ClampedArray([200, 0, 0, 255]) };
  expect(seen(sticker(dot, 0, false))).toEqual(["#"]);
  expect(seen(sticker(dot, 1, false))).toEqual(["ooo", "o#o", "ooo"]);
  expect(seen(sticker(dot, 0, true))).toEqual([".....", ".....", "..#..", ".....", "....s"]);
  expect(seen(sticker(dot, 1, true))).toEqual([".......", ".......", "..ooo..", "..o#o..", "..oooss", "....sss", "....sss"]);
});

test.each(SETTINGS)("with stroke %i and shadow %s, both files show what the preview shows", async (stroke, shadow) => {
  const preview = sticker(sprite(), stroke, shadow);
  expect(preview.side).toBe(80 + 2 * (stroke + (shadow ? 2 : 0)));

  const png = enlarge(preview, 10);
  expect(png.side).toBe(preview.side * 10);
  const middles = preview.data.map((_, i) => {
    const [x, y] = [Math.floor(i / 4) % preview.side, Math.floor(i / 4 / preview.side)];
    return png.data[((y * 10 + 5) * png.side + x * 10 + 5) * 4 + (i % 4)];
  });
  expect(middles).toEqual(preview.data);

  const { data } = await sharp(Buffer.from(vector(preview).replace("<svg ", `<svg width="${preview.side}" height="${preview.side}" `))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const most = preview.data.reduce((worst, value, i) => Math.max(worst, Math.abs(value - data[i])), 0);
  expect(most).toBeLessThanOrEqual(3); // the shadow's color is rounded through its half light
});
