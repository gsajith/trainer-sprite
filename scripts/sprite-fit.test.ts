import { expect, test } from "vitest";
import { counts, faults, type Fit, KNOWN, type Result, sorted } from "./sprite-fit.ts";

test("sprites are measured for styles and for what sizes them, not for other files", () => {
  for (const file of ["app/account/account.module.css", "lib/sprite-size.ts", "app/machine/output.tsx", "app/account/account-view.tsx"]) expect(counts(file), file).toBe(true);
  for (const file of ["README.md", "app/page.tsx", "lib/credits.ts"]) expect(counts(file), file).toBe(false);
});

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
const fits: Fit = { sprite: box(10, 10, 138, 202), room: box(0, 0, 160, 202), art: { width: 1, height: 1 }, smooth: false, scrolls: false, beside: true, size: "128 x 192" };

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

const [{ fault, ...known }] = KNOWN;
/** The known fault, in a state that nobody has listed. */
const made: Result = { ...known, state: "a-made-up-state", beside: true, faults: [fault] };

test("a known fault is known in any state that shows the sprite beside a photo", () => {
  expect(sorted([made, { ...made, state: "another-one" }])).toEqual({ fresh: [], known: [made, { ...made, state: "another-one" }], gone: [] });
});

test.each<[string, Partial<Result>]>([
  ["not beside a photo", { beside: false }],
  ["with a sprite of another shape", { sprite: "large-tall" }],
  ["in another width", { width: known.width + 40 }],
  ["on a screen of another scale", { scale: known.scale + 1 }],
  ["with another fault", { faults: ["the page scrolls sideways"] }],
  ["with another fault as well", { faults: [fault, "the page scrolls sideways"] }],
])("a fault %s is a new one", (_, other) => {
  const result = { ...made, ...other };
  expect(sorted([made, result])).toMatchObject({ fresh: [result], known: [made] });
});

test("a known fault that one of its states lost, or that nothing was measured for, is gone", () => {
  expect(sorted([made, { ...made, state: "fixed", faults: [] }])).toEqual({ fresh: [], known: [made], gone: [KNOWN[0]] });
  expect(sorted([{ ...made, beside: false, faults: [] }])).toEqual({ fresh: [], known: [], gone: [KNOWN[0]] });
});
