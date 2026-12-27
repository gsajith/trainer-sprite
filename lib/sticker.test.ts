import { expect, test } from "vitest";
import { grow } from "./sticker";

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
