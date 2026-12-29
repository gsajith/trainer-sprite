import { expect, test } from "vitest";
import { cropPosition } from "./crop";

const UPRIGHT = { width: 750, height: 1000 };
/** Shows the photo's whole width and the middle third of its height, or any other. */
const STRIP = { width: 300, height: 132 };
const SHOWN = 132 / 400;

/** The part of the photo's height that shows at this position. */
function shown(position: string) {
  const top = (parseFloat(position.split(" ")[1]) / 100) * (1 - SHOWN);
  return { top, bottom: top + SHOWN };
}
const box = (top: number, bottom: number, left = 0.4, right = 0.6) => ({ top, bottom, left, right });

test("a box in the middle is centered", () => {
  const { top, bottom } = shown(cropPosition(box(0.5, 0.7), UPRIGHT, STRIP));
  expect((top + bottom) / 2).toBeCloseTo(0.6);
});

test.each([
  ["top", box(0, 0.1), "50% 0%"],
  ["bottom", box(0.9, 1), "50% 100%"],
])("a box at the %s stops the strip at the photo's edge", (_, where, position) => {
  expect(cropPosition(where, UPRIGHT, STRIP)).toBe(position);
});

test("somebody taller than the strip shows from the head down", () => {
  const { top, bottom } = shown(cropPosition(box(0.46, 0.86), UPRIGHT, STRIP));
  expect(top).toBeLessThan(0.46);
  expect(top).toBeGreaterThan(0.43);
  expect(bottom).toBeGreaterThan(0.66); // the box's center
});

test("the center of a box over twice as tall as the strip still shows", () => {
  const { top, bottom } = shown(cropPosition(box(0.05, 0.95), UPRIGHT, STRIP));
  expect(bottom).toBeCloseTo(0.5);
  expect(top).toBeGreaterThan(0);
});

test("a wide photo in an upright spot moves sideways, and a box wider than the spot is centered", () => {
  const [wide, spot] = [{ width: 1000, height: 500 }, { width: 100, height: 200 }]; // a quarter of the width shows
  expect(cropPosition(box(0, 1, 0.7, 0.8), wide, spot)).toBe("83.33% 50%"); // from 0.625, where 0.75 is the last
  expect(cropPosition(box(0, 1, 0.4, 0.9), wide, spot)).toBe("70% 50%"); // from 0.525
});

test("a photo of the spot's own shape has nowhere to move", () => {
  expect(cropPosition(box(0.8, 1), STRIP, STRIP)).toBe("50% 50%");
});

test("without a box, or before the photo's size is known, there is no position", () => {
  expect(cropPosition(undefined, UPRIGHT, STRIP)).toBe("");
  expect(cropPosition(box(0, 1), { width: 0, height: 0 }, STRIP)).toBe("");
});
