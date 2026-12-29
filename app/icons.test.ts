import path from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import manifest from "./manifest";

const NAVY = [0x1b, 0x1f, 0x4b];

async function pixels(file: string) {
  const { data, info } = await sharp(path.join(import.meta.dirname, "..", file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { size: info.width, height: info.height, at: (x: number, y: number) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)] };
}

/** Checks that a file is the 16 px mark, `scale` times as large, in the middle of a navy square. */
async function expectMark(file: string, size: number, scale: number) {
  const mark = await pixels("app/icon1.png");
  const icon = await pixels(file);
  expect([icon.size, icon.height]).toEqual([size, size]);
  const edge = (size - 16 * scale) / 2;
  const wrong: string[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const column = Math.floor((x - edge) / scale);
      const row = Math.floor((y - edge) / scale);
      const expected = column >= 0 && column < 16 && row >= 0 && row < 16 ? mark.at(column, row) : NAVY;
      if (String(icon.at(x, y)) !== String(expected)) wrong.push(`${x},${y}`);
    }
  }
  expect(wrong.slice(0, 5), file).toEqual([]);
}

test("the tab and home screen icons are the mark at whole-number scales", async () => {
  await expectMark("app/icon1.png", 16, 1);
  await expectMark("app/icon2.png", 32, 2);
  // iOS rounds the corners, so this one has a navy edge around the mark.
  await expectMark("app/apple-icon.png", 180, 9);
});

test("every icon in the manifest is the mark, and a maskable one keeps it inside the safe circle", async () => {
  const scales: Record<string, number> = { "icon-192": 12, "icon-512": 32, "maskable-192": 7, "maskable-512": 19 };
  const mark = await pixels("app/icon1.png");
  const icons = manifest().icons ?? [];
  expect(icons).toHaveLength(4);
  for (const { src, sizes, purpose } of icons) {
    const name = path.basename(src, ".png");
    const size = Number.parseInt(sizes ?? "", 10);
    await expectMark(`public${src}`, size, scales[name]);
    if (purpose !== "maskable") continue;
    // The circle's radius is 40% of the icon. Measured from the middle to the farthest corner of each drawn pixel.
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (String(mark.at(x, y)) === String(NAVY)) continue;
        const reach = Math.hypot(Math.max(8 - x, x + 1 - 8), Math.max(8 - y, y + 1 - 8)) * scales[name];
        expect(reach).toBeLessThanOrEqual(0.4 * size);
      }
    }
  }
});
