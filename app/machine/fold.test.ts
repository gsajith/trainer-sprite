import { expect, test } from "vitest";
import { fold } from "./fold";

/** A keyframe's slide, turn and opacity, to two decimals. */
const read = ({ transform, opacity }: Keyframe) => [...String(transform).matchAll(/(?:translateX|rotateY)\((-?[\d.]+)/g)].map(([, value]) => Number(Number(value).toFixed(2))).concat(Number(opacity ?? 1));

// The numbers are the approved mockup's, for its tile of 125.5 pixels and gap of 14.
test("the step starts and ends with every tile in a place of the row, and is the approved one between", () => {
  const { arrives, stays, leaves } = fold(125.5, 14);
  expect([arrives, stays, leaves].map((frames) => frames.length)).toEqual([19, 19, 19]);
  expect([0, 9, 18].map((i) => read(stays[i]))).toEqual([[-139.5, 1], [-69.75, 1], [0, 1]]);
  expect([0, 9, 18].map((i) => read(arrives[i]))).toEqual([[-139.5, -90, 0], [-69.75, -63.63, 1], [0, 0, 1]]);
  expect([0, 9, 18].map((i) => read(leaves[i]))).toEqual([[0, 0, 1], [69.75, 63.63, 1], [139.5, 90, 0]]);
  expect([arrives[0].transformOrigin, leaves[0].transformOrigin]).toEqual(["100% 50%", "0 50%"]);
});
