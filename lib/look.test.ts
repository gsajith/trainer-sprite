import { expect, test } from "vitest";
import { COLORS, contrast, textPairs } from "./look";
import { PALETTES, pixelTextPairs } from "./pixel";

test("contrast matches WCAG's own values", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
});

test.each(Object.entries(COLORS))("%s is readable in light and dark", (_, { light, dark }) => {
  for (const { name, ratio } of [...textPairs(light), ...textPairs(dark)]) expect(ratio, name).toBeGreaterThanOrEqual(4.5);
});

test.each(Object.entries(PALETTES))("the pixel look's %s colors are readable by day and at night", (_, { day, night }) => {
  for (const { name, colors } of [...pixelTextPairs(day), ...pixelTextPairs(night)]) expect(contrast(...colors), name).toBeGreaterThanOrEqual(4.5);
});
