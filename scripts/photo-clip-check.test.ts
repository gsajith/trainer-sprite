import { expect, test } from "vitest";
import { outside } from "./photo-clip-check.ts";

type Color = [number, number, number];

/** What the check finds in a 5 by 5 picture whose corners are 2 pixels: line but for the last column, with one pixel in the column before it that holds some photo. */
const found = (y: number, red: Color, cyan: Color) => {
  const picture = (pixel: Color) => Uint8Array.from(Array.from({ length: 25 }, (_, i): Color => (i % 5 === 4 ? [36, 40, 88] : i === y * 5 + 3 ? pixel : [0, 255, 0])).flat());
  return outside({ data: picture(red), width: 5, height: 5 }, picture(cyan), 2).found;
};
const [CORNER, SIDE] = [3, 2];

// The first three pairs of colours are what WebKit drew at 1280 px and 1x.
test("a soft corner pixel of the line passes when the photo hardly shows in it", () => {
  expect(found(CORNER, [25, 162, 27], [11, 176, 40])).toEqual([]);
});

test("a photo as faint as the corner's is outside on a straight side", () => {
  expect(found(SIDE, [20, 145, 35], [14, 151, 41])).toEqual([{ x: 3, y: SIDE }]);
});

test("a corner pixel that shows more of the photo is outside", () => {
  expect(found(CORNER, [72, 137, 18], [8, 201, 82])).toEqual([{ x: 3, y: CORNER }]);
});

test("a photo as faint as the corner's is outside where there is no line", () => {
  expect(found(CORNER, [49, 38, 83], [35, 52, 96])).toEqual([{ x: 3, y: CORNER }]);
});
