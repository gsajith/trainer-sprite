import { expect, test } from "vitest";
import { inWords, missing, presetOf, presetSettings, readSettings, stepsOf } from "./cleanup-steps";

const step = (name: string) => stepsOf("overworld").find((one) => one.name === name)!;

test("the presets are found again, and any change to what runs is none of them", () => {
  for (const kind of ["trainer", "overworld"] as const)
    for (const preset of ["raw", "light", "full"] as const) expect(presetOf(presetSettings(preset, kind), kind)).toBe(preset);
  const full = presetSettings("full", "trainer");
  expect(presetOf({ ...full, lit: false }, "trainer")).toBeUndefined();
  expect(presetOf({ ...full, colors: 12 }, "trainer")).toBeUndefined();
  // The merge step is off in full, so its number changes nothing.
  expect(presetOf({ ...full, distance: 40 }, "trainer")).toBe("full");
});

test("a step waits for the one it needs, and for that one's needs", () => {
  const settings = presetSettings("full", "overworld");
  expect(missing(step("face"), settings, "overworld")).toBeUndefined();
  expect(missing(step("face"), { ...settings, mirror: false }, "overworld")?.name).toBe("mirror");
  // The mirror switch is on, but it does nothing without the grid.
  expect(missing(step("face"), { ...settings, grid: false }, "overworld")?.name).toBe("mirror");
  expect(inWords({ ...settings, grid: false }, "overworld")).toBe("background, resize fewest=26 most=31");
});

test("a request may send only a switch for every step and numbers in range", () => {
  const light = presetSettings("light", "trainer");
  expect(readSettings({ ...light, "--out": "/" }, "trainer")).toEqual(light);
  for (const wrong of [null, "light", {}, { ...light, grid: 1 }, { ...light, distance: 0 }, { ...light, most: 81 }, { ...light, colors: 2.5 }, { ...light, colors: "15" }])
    expect(readSettings(wrong, "trainer")).toBeNull();
});
