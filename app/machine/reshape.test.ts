import { expect, test } from "vitest";
import { softly } from "./reshape";

test("softly gives the time at which the machine's soft pace has got so far", () => {
  expect(softly(0)).toBeCloseTo(0, 3);
  expect(softly(1)).toBeCloseTo(1, 3);
  expect(softly(0.7755)).toBeCloseTo(0.5, 2); // cubic-bezier(0.4, 0, 0.2, 1) halfway through its time
});
