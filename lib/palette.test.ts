import { expect, test } from "vitest";
import { contrast, PALETTES, textPairs } from "./palette";

test("contrast matches WCAG's own values", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
});

test.each(Object.entries(PALETTES))("every text is readable by %s", (_, palette) => {
  for (const { name, colors } of textPairs(palette)) expect(contrast(...colors), name).toBeGreaterThanOrEqual(4.5);
});
