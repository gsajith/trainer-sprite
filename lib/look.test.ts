import { expect, test } from "vitest";
import { COLORS, contrast, textPairs } from "./look";

test("contrast matches WCAG's own values", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
});

test.each(Object.entries(COLORS))("%s is readable in light and dark", (_, { light, dark }) => {
  for (const { name, ratio } of [...textPairs(light), ...textPairs(dark)]) expect(ratio, name).toBeGreaterThanOrEqual(4.5);
});
