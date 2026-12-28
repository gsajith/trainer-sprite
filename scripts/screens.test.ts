import sharp from "sharp";
import { expect, test } from "vitest";
import { difference, mayDiffer } from "./screens";

const picture = (width: number, spots: [number, number][] = []) => {
  const data = Buffer.alloc(width * 5 * 3, 200);
  for (const [x, y] of spots) data[(y * width + x) * 3] = 201;
  return sharp(data, { raw: { width, height: 5, channels: 3 } }).png().toBuffer();
};

test("pictures with the same pixels don't differ, however they are compressed", async () => {
  const one = await picture(9, [[2, 1]]);
  expect(await difference(one, await sharp(one).png({ compressionLevel: 0 }).toBuffer())).toBeUndefined();
});

test("one pixel that is one shade off is found, and where", async () => {
  expect(await difference(await picture(9), await picture(9, [[2, 1]]))).toBe("1 pixels, within 1 x 1 at 2,1");
  expect(await difference(await picture(9), await picture(9, [[2, 1], [5, 3]]))).toBe("2 pixels, within 4 x 3 at 2,1");
});

test("pictures of another size differ", async () => {
  expect(await difference(await picture(9), await picture(10))).toBe("9 x 5 on main, 10 x 5 here");
});

const states = ["empty", "done"];

test("a branch names what may differ", () => {
  expect(mayDiffer("# why\ndone # the new key\n\nsaved-files\n", "# why\n", states)).toEqual(["done", "saved-files"]);
});

test("a list left over from a merged pull request allows nothing, even with a state that is gone", () => {
  expect(mayDiffer("done\n", "done\n", states)).toEqual([]);
  expect(mayDiffer("gone\n", "gone\n", states)).toEqual([]);
});

test("a misspelled state is an error", () => {
  expect(() => mayDiffer("doen\n", "", states)).toThrow("doen");
});
