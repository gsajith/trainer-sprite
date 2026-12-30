import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { expect, test } from "vitest";
import { decode, encode } from "./png";
import { lay, type Pixels, sticker } from "./sticker";

const EXAMPLES = readdirSync("public/examples", { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name);
const COLORS = [[197, 115, 82], [123, 65, 49], [246, 189, 164], [16, 16, 24]];
/** A made-up sprite of a few flat colors, clear around the edge. */
const sprite = (): Pixels => {
  const data = new Uint8ClampedArray(20 * 20 * 4);
  for (let i = 0; i < 400; i++) if (i % 20 > 1 && i > 40) data.set([...COLORS[(i * 7 + (i >> 3)) % 4], 255], i * 4);
  return { width: 20, height: 20, data };
};
const pixel = ({ width, data }: Pixels, x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)].join();

test.each([3, 4] as const)("a PNG of %i values a pixel is read exactly, whatever its rows are filtered with", async (values) => {
  const noisy = Buffer.from(Array.from({ length: 64 * 50 * values }, (_, i) => (i * i * 31 + (i >> 5) * 17) % 256));
  const smooth = Buffer.from(Array.from({ length: 64 * 50 * values }, (_, i) => ((i % (64 * values)) + i / 200) % 256));
  for (const raw of [noisy, smooth]) {
    const file = await sharp(raw, { raw: { width: 64, height: 50, channels: values } }).png({ adaptiveFiltering: true }).toBuffer();
    const read = await decode(file);
    expect([read.width, read.height]).toEqual([64, 50]);
    expect(Buffer.from(read.data).equals(await sharp(file).ensureAlpha().raw().toBuffer())).toBe(true);
  }
});

test.each([2, 4, 16, 200])("a PNG with a palette of %i colors is read exactly, clear parts too", async (colours) => {
  const raw = Buffer.from(Array.from({ length: 61 * 40 }, (_, i) => ((i * 7) % colours ? [((i * 7) % colours) + 20, 90, 160 - ((i * 7) % colours) / 2, 255] : [0, 0, 0, 0])).flat());
  const file = await sharp(raw, { raw: { width: 61, height: 40, channels: 4 } }).png({ palette: true, colours, dither: 0 }).toBuffer();
  expect(file[25]).toBe(3);
  expect(Buffer.from((await decode(file)).data).equals(await sharp(file).ensureAlpha().raw().toBuffer())).toBe(true);
});

test("every example sprite is read exactly", async () => {
  const kinds = await Promise.all(
    EXAMPLES.map(async (name) => {
      const file = await readFile(`public/examples/${name}/sprite.png`);
      expect(Buffer.from((await decode(file)).data).equals(await sharp(file).ensureAlpha().raw().toBuffer()), name).toBe(true);
      return file[25];
    }),
  );
  expect(new Set(kinds)).toEqual(new Set([3, 6])); // both kinds that the cleanup makes
});

test("another kind of PNG is an error", async () => {
  const raw = { raw: { width: 2, height: 2, channels: 3 } } as const;
  await expect(decode(await sharp(Buffer.alloc(12), raw).toColourspace("b-w").png().toBuffer())).rejects.toThrow("a kind of PNG");
  await expect(decode(await sharp(Buffer.alloc(12), raw).jpeg().toBuffer())).rejects.toThrow("not a PNG");
});

test.each([1, 1.37, 4.5, 8.533, 9])("at %f times its size, a saved sprite has one color of its own in each square", async (times) => {
  const [own, x, y] = [sprite(), 3.3, 5.8];
  const back: Pixels = { width: 220, height: 220, data: new Uint8ClampedArray(220 * 220 * 4).fill(200) };
  for (let i = 3; i < back.data.length; i += 4) back.data[i] = 255;
  lay(back, { pixels: sticker(own, 1, true), x, y, times });
  const { data, info } = await sharp(await encode(back)).raw().toBuffer({ resolveWithObject: true });
  const file = { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
  expect([file.width, file.height]).toEqual([220, 220]);

  const edge = (at: number, start: number) => Math.round(start + (at + 3) * times); // 3 for the outline and the shadow
  for (let row = 0; row < 20; row++)
    for (let column = 0; column < 20; column++) {
      const color = pixel(own, column, row);
      if (color.endsWith(",0")) continue;
      const seen = new Set<string>();
      for (let down = edge(row, y); down < edge(row + 1, y); down++) for (let across = edge(column, x); across < edge(column + 1, x); across++) seen.add(pixel(file, across, down));
      expect([...seen]).toEqual([color]);
    }
});

test("a PNG larger than it may be, or with more in it than its size says, is an error before it takes any room", async () => {
  const file = await encode({ width: 300, height: 20, data: new Uint8ClampedArray(300 * 20 * 4) });
  expect((await decode(file, 300)).width).toBe(300);
  await expect(decode(file, 299)).rejects.toThrow("too large");
  new DataView(file.buffer).setUint32(20, 10); // half of its rows
  await expect(decode(file)).rejects.toThrow("more than");
});
