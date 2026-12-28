import { expect, test } from "vitest";
import { sendSize } from "./shrink";

test.each([
  ["a phone photo shrinks", [3024, 4032], { width: 864, height: 1152 }],
  ["a photo that fits stays as it is", [768, 1152], { width: 768, height: 1152 }],
  ["a small one grows to the classifier's smallest side", [200, 300], { width: 280, height: 420 }],
  ["a tiny one is too small to see anybody in", [199, 300], null],
  ["a strip can't fit both limits", [200, 2000], null],
])("%s", (_, [width, height], size) => expect(sendSize(width, height)).toEqual(size));
