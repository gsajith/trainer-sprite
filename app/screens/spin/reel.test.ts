import { expect, test } from "vitest";
import { distance, position, type Ride, type Settle, stillAt } from "./reel";

const ride = (settle: Settle, more: Partial<Ride> = {}): Ride => ({ speed: 8, run: 1350, settle, settleTime: 430, settleSize: 20, ...more });
const all = (one: Ride, from: number, to: number) => Array.from({ length: Math.round(to - from) + 1 }, (_, i) => position(from + i, one));

test.each<Settle>(["bounce", "clunk", "glide"])("a reel that ends with a %s only runs forward, reaches a whole photo when its run is over, and stays there", (settle) => {
  const one = ride(settle);
  const run = all(one, 0, one.run);
  expect(run[0]).toBe(0);
  expect(run.every((at, i) => i === 0 || at >= run[i - 1])).toBe(true);
  expect(run.at(-1)).toBeCloseTo(distance(one), 5);
  expect(position(stillAt(one), one)).toBe(distance(one));
  expect(position(60_000, one)).toBe(distance(one));
});

test.each<Settle>(["bounce", "clunk", "glide"])("a reel that ends with a %s never jumps", (settle) => {
  const one = ride(settle);
  const way = all(one, 0, stillAt(one) + 10);
  expect(Math.max(...way.map((at, i) => (i ? Math.abs(at - way[i - 1]) : 0)))).toBeLessThan(0.02); // full speed is 0.008 a millisecond
});

test("a bounce goes past its place and a clunk jumps back, neither by more than its size", () => {
  const [past, back] = (["bounce", "clunk"] as const).map((settle) => all(ride(settle), 1350, 1780).map((at) => at - distance(ride(settle))));
  expect(Math.max(...past)).toBeGreaterThan(0.05);
  expect(Math.max(...past)).toBeLessThanOrEqual(0.2);
  expect(Math.min(...past)).toBeGreaterThanOrEqual(0);
  expect(Math.min(...back)).toBeLessThan(-0.05);
  expect(Math.min(...back)).toBeGreaterThanOrEqual(-0.2);
});

test("a slowdown longer than the run still ends on a whole photo", () => {
  const one = ride("glide", { run: 400, settleTime: 1500 });
  expect(position(400, one)).toBe(distance(one));
  expect(position(399, one)).toBeCloseTo(distance(one), 2);
});
