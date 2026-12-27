import { expect, test } from "vitest";
import { filledIn, inWords, missing, presetOf, presetSettings, readSettings, stepsOf } from "./cleanup-steps";

const step = (name: string) => stepsOf("overworld").find((one) => one.name === name)!;

test("the presets are found again, and any change to what runs is none of them", () => {
  for (const kind of ["trainer", "overworld"] as const)
    for (const preset of ["raw", "light", "full", "standard"] as const) expect(presetOf(presetSettings(preset, kind), kind)).toBe(preset);
  const full = presetSettings("full", "trainer");
  expect(presetOf({ ...full, lit: false }, "trainer")).toBeUndefined();
  expect(presetOf({ ...full, colors: 12 }, "trainer")).toBeUndefined();
  // The merge step is off in full, so its number changes nothing.
  expect(presetOf({ ...full, distance: 40 }, "trainer")).toBe("full");
});

test("the standard cleanup of each type is the approved mix", () => {
  const standard = { trainer: presetSettings("standard", "trainer"), overworld: presetSettings("standard", "overworld") };
  expect(inWords(standard.trainer, "trainer")).toBe("size=nearest inside, background, shades, resize fewest=68 most=80, ratio, merge distance=16, ladder, skin, limit colors=16, outline");
  expect(inWords(standard.overworld, "overworld")).toBe("size=grid, background, shades, mirror, resize fewest=26 most=32, heads, ratio, merge distance=16, ladder, skin, limit colors=16, outline, lit darker=51");
  for (const kind of ["trainer", "overworld"] as const) expect(readSettings(standard[kind], kind)).toEqual(standard[kind]);
});

test("a step waits for the one it needs, and for that one's needs", () => {
  const settings = presetSettings("full", "overworld");
  expect(missing(step("face"), settings, "overworld")).toBeUndefined();
  expect(missing(step("face"), { ...settings, mirror: false }, "overworld")).toBe("Mirror the grid");
  // The mirror switch is on, but it does nothing without the grid. The color steps run on any size.
  const plain = { ...settings, size: "average" };
  expect(missing(step("face"), plain, "overworld")).toBe("Mirror the grid");
  expect(missing(step("mirror"), plain, "overworld")).toBe("Snap to the drawn grid");
  expect(inWords(plain, "overworld")).toBe("size=average inside, background, shades, resize fewest=26 most=31, ratio, ladder, skin, limit colors=15, outline, lit darker=51");
  expect(inWords({ ...presetSettings("raw", "trainer"), size: "nearest", inside: false }, "trainer")).toBe("size=nearest rows=80");
});

test("a request may send only a switch for every step and numbers in range", () => {
  const light = presetSettings("light", "trainer");
  expect(readSettings({ ...light, "--out": "/" }, "trainer")).toEqual(light);
  for (const wrong of [null, "light", { ...light, outline: 1 }, { ...light, size: "biggest" }, { ...light, inside: "yes" }, { ...light, rows: 5000 }, { ...light, distance: 0 }, { ...light, most: 81 }, { ...light, colors: 2.5 }, { ...light, colors: "15" }])
    expect(readSettings(wrong, "trainer")).toBeTypeOf("string");
  expect(readSettings({ ...light, most: 81 }, "trainer")).toBe('"Most rows" takes a whole number from 20 to 80.');
});

test("a page opened before a step was added still gets its sprite", () => {
  const older = presetSettings("light", "trainer");
  delete older.lit;
  delete older.darker;
  expect(readSettings(older, "trainer")).toEqual(presetSettings("light", "trainer"));
  expect(filledIn(older, "trainer")).toEqual(presetSettings("light", "trainer"));
});
