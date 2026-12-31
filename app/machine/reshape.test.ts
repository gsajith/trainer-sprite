// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { restOf, softly } from "./reshape";

test("softly gives the time at which the machine's soft pace has got so far", () => {
  expect(softly(0)).toBeCloseTo(0, 3);
  expect(softly(1)).toBeCloseTo(1, 3);
  expect(softly(0.7755)).toBeCloseTo(0.5, 2); // cubic-bezier(0.4, 0, 0.2, 1) halfway through its time
});

test("a part's place at rest leaves out what its top still moves it by", () => {
  const part = document.body.appendChild(document.createElement("div"));
  Object.defineProperties(part, { offsetLeft: { value: 12 }, offsetTop: { value: 76 } });
  expect(restOf(part)).toEqual({ x: 12, y: 76 });
  part.style.cssText = "position: relative; top: 50px";
  expect(restOf(part)).toEqual({ x: 12, y: 26 });
});
