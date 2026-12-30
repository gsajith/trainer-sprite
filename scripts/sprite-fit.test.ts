import { expect, test } from "vitest";
import { counts, faults, type Fit } from "./sprite-fit.ts";

test("sprites are measured for styles and for what sizes them, not for other files", () => {
  for (const file of ["app/account/account.module.css", "lib/sprite-size.ts", "lib/scene.ts", "app/machine/output.tsx", "app/account/account-view.tsx"]) expect(counts(file), file).toBe(true);
  for (const file of ["README.md", "app/page.tsx", "lib/credits.ts"]) expect(counts(file), file).toBe(false);
});

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
const fits: Fit = { sprite: box(10, 10, 138, 202), room: box(0, 0, 160, 202), art: { width: 1, height: 1 }, smooth: false, scrolls: false, drawn: false, size: "128 x 192" };

test("a sprite inside its box with whole or smoothed pixels fits", () => {
  expect(faults(fits, 1)).toEqual([]);
  expect(faults({ ...fits, key: box(0, 0, 160, 10) }, 1)).toEqual([]);
  expect(faults({ ...fits, art: { width: 1.5, height: 1.5 } }, 2)).toEqual([]);
  expect(faults({ ...fits, art: { width: 0.8, height: 0.8 }, smooth: true }, 1)).toEqual([]);
});

test.each<[string, Partial<Fit>]>([
  ["10.0 px outside", { sprite: box(-10, 10, 118, 202) }],
  ["8.0 px outside", { sprite: box(40, 10, 168, 202) }],
  ["5.0 px outside", { sprite: box(10, -5, 138, 187) }],
  ["3.0 px outside", { sprite: box(10, 13, 138, 205) }],
  ["square", { art: { width: 1, height: 1.2 } }],
  ["0.92 of the screen's", { art: { width: 0.92, height: 0.92 } }],
  ["1.50 of the screen's", { art: { width: 1.5, height: 1.5 } }],
  ["sideways", { scrolls: true }],
  ["New photo key lies 5.0 px over", { key: box(0, 0, 15, 30) }],
])("%s is a fault", (words, wrong) => {
  expect(faults({ ...fits, ...wrong }, 1)).toEqual([expect.stringContaining(words)]);
});
