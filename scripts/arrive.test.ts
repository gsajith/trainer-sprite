import { expect, test } from "vitest";
import { counts, type Frame, jumps, steps } from "./arrive.ts";

test("the arrival is played for what moves the finished screen, not for other files", () => {
  for (const file of ["app/machine/output.module.css", "app/machine/jiggle.ts", "app/lineup/lineup.module.css", "app/sprite-screen.tsx", "app/screens/tuner.tsx", "lib/look.ts", "scripts/arrive.ts"]) expect(counts(file), file).toBe(true);
  for (const file of ["README.md", "app/machine/jiggle.test.ts", "app/page.tsx", "lib/credits.ts"]) expect(counts(file), file).toBe(false);
});

/** A travel of 700 ms at a frame every 20, with the picture's upper edge at these places. */
const frames = (top: (time: number) => number): Frame[] =>
  Array.from({ length: 60 }, (_, i) => i * 20).map((time) => ({ time, travels: time < 700, boxes: { "the picture": { left: 0, top: top(time), right: 100, bottom: 200 } } }));

test("a snap at the end of the travel is a jump, and one long after it too", () => {
  expect(jumps(steps(frames((time) => (time < 700 ? 24 : 0))).most)).toEqual([{ name: "the picture", step: 24, time: 0 }]);
  expect(jumps(steps(frames((time) => (time < 1100 ? 0 : 5))).most)).toEqual([{ name: "the picture", step: 5, time: 400 }]);
});

test("large steps early in the travel and small ones near its end are none", () => {
  expect(jumps(steps(frames((time) => (time < 640 ? time : 640 + (time - 640) / 10))).most)).toEqual([]);
});

test("the longest time between two frames counts from near the end on", () => {
  const all = frames(() => 0);
  expect(steps(all.filter(({ time }) => time < 100 || time > 300)).gap).toBe(20);
  expect(steps(all.filter(({ time }) => time < 700 || time > 760)).gap).toBe(100);
});

test("a machine that never travels, or never stops, can't pass", () => {
  expect(() => steps(frames(() => 0).map((frame) => ({ ...frame, travels: false })))).toThrow("doesn't travel");
  expect(() => steps(frames(() => 0).map((frame) => ({ ...frame, travels: true })))).toThrow("never gets there");
});
