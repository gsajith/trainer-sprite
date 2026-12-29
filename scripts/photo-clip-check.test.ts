import { expect, test } from "vitest";
import { outside } from "./photo-clip-check.ts";

type Color = [number, number, number];

/** What the check finds in a pixel with line on its left, above and below, and only background on its right. */
const found = (red: Color, cyan: Color) => {
  const [line, back]: Color[] = [[0, 255, 0], [36, 40, 88]];
  const picture = (pixel: Color) => Uint8Array.from([line, line, back, line, pixel, back, line, line, back].flat());
  return outside({ data: picture(red), width: 3, height: 3 }, picture(cyan)).found;
};

// The colours are those that WebKit on Linux drew at 1280 px and 1x.
test("a soft corner pixel of the line passes when the photo hardly shows in it", () => {
  expect(found([25, 162, 27], [11, 176, 40])).toEqual([]);
});

test("a photo that shows beside the line is outside", () => {
  expect(found([72, 137, 18], [8, 201, 82])).toEqual([{ x: 1, y: 1 }]);
});

test("a photo as faint as the corner's is outside where there is no line", () => {
  expect(found([49, 38, 83], [35, 52, 96])).toEqual([{ x: 1, y: 1 }]);
});
