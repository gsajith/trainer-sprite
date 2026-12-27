import { expect, test } from "vitest";
import { sendSize } from "./shrink";

test.each([
  ["a phone photo shrinks", [3024, 4032], { width: 1152, height: 1536 }],
  ["a photo that fits stays as it is", [1024, 1536], { width: 1024, height: 1536 }],
  ["a tiny one grows to the classifier's smallest side", [140, 200], { width: 280, height: 400 }],
  ["a strip can't fit both limits", [200, 2000], null],
])("%s", (_, [width, height], size) => expect(sendSize(width, height)).toEqual(size));
