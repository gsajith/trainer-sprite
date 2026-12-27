import { expect, test } from "vitest";
import { COLORS, contrast, textPairs } from "./look";
import { buttonText, DAY, NIGHT, textColor } from "./pixel";

test("contrast matches WCAG's own values", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
});

test.each(Object.entries(COLORS))("%s is readable in light and dark", (_, { light, dark }) => {
  for (const { name, ratio } of [...textPairs(light), ...textPairs(dark)]) expect(ratio, name).toBeGreaterThanOrEqual(4.5);
});

test.each([
  ["day", DAY, false],
  ["night", NIGHT, true],
] as const)("the pixel look is readable by %s", (_, colors, night) => {
  for (const back of ["paper", "sky", "skyLow", "skyHigh"] as const) expect(contrast(textColor(night), colors[back]), back).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.soft, colors.paper), "labels").toBeGreaterThanOrEqual(4.5);
  expect(contrast(buttonText(night), colors.coral), "button").toBeGreaterThanOrEqual(4.5);
});
