import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { expect, test } from "vitest";
import manifest from "./manifest";

const NAVY = [0x1b, 0x1f, 0x4b];
const at = (file: string) => path.join(import.meta.dirname, "..", file);

// The approved pictures. A new one means a new hash here. The 16 and the 32 icons are drawn on their own, so neither is a rescale of another file.
const SOURCES = {
  "app/opengraph-image.png": "9ecc125c11f19734757bd7b15556a63b5237113f1c50143549b9c828f77f6765", // the picture of a shared link
  "app/icon1.png": "bd41b8a11a8726f93c4cfa4c45b1131a6458b15376dcf3934810732186088542",
  "app/icon2.png": "e99cda488d20bbe3a687aed287287d079db18cd2f5753efc757d7b00c89456a2",
  "public/icons/icon-512.png": "c6e75d26638c35973bc10e79f14aa7b8bbc7570cc9a44c598c1f9a09d867e6dd",
};

/** The 512 drawing at `width`, with square pixels, on navy. */
const drawing = (width: number) => sharp(at("public/icons/icon-512.png")).flatten({ background: "#1b1f4b" }).resize(width, width, { kernel: "nearest" }).raw().toBuffer();

test("the link picture and the 16, 32 and 512 icons are the approved files, byte for byte", () => {
  for (const [file, hash] of Object.entries(SOURCES)) expect(createHash("sha256").update(readFileSync(at(file))).digest("hex"), file).toBe(hash);
});

test("the apple and maskable icons are full squares with the drawing in the middle", async () => {
  // Each with the size of one cell of the drawing's 16 by 16 grid.
  for (const [file, size, cell] of [["app/apple-icon.png", 180, 11], ["public/icons/maskable-192.png", 192, 8], ["public/icons/maskable-512.png", 512, 22]] as const) {
    const { data, info } = await sharp(at(file)).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels], file).toEqual([size, size, 3]); // three channels: no transparent pixel
    const width = 16 * cell;
    const edge = (size - width) / 2;
    const expected = await drawing(width);
    let wrong = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const inside = x >= edge && x < edge + width && y >= edge && y < edge + width;
        const from = ((y - edge) * width + x - edge) * 3;
        const colour = inside ? [...expected.subarray(from, from + 3)] : NAVY;
        if (String([...data.subarray((y * size + x) * 3, (y * size + x) * 3 + 3)]) !== String(colour)) wrong++;
        // The circle's radius is 40% of the icon, measured from the middle to the far corner of each drawn pixel.
        else if (file.includes("maskable") && String(colour) !== String(NAVY)) expect(Math.hypot(Math.max(size / 2 - x, x + 1 - size / 2), Math.max(size / 2 - y, y + 1 - size / 2))).toBeLessThanOrEqual(0.4 * size);
      }
    }
    expect(wrong, file).toBe(0);
  }
});

test("the manifest's 192 icon is the 512 drawing, smaller", async () => {
  expect(manifest().icons).toHaveLength(4);
  const small = await sharp(at("public/icons/icon-192.png")).flatten({ background: "#1b1f4b" }).raw().toBuffer();
  expect(small.equals(await drawing(192))).toBe(true);
});
