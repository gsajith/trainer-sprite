// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { reshape, restOf, softly, turnBack } from "./reshape";

afterEach(() => vi.unstubAllGlobals());

test("softly gives the time at which the machine's soft pace has got so far", () => {
  expect(softly(0)).toBeCloseTo(0, 3);
  expect(softly(1)).toBeCloseTo(1, 3);
  expect(softly(0.7755)).toBeCloseTo(0.5, 2); // cubic-bezier(0.4, 0, 0.2, 1) halfway through its time
});

test("a part's place at rest leaves out what its top still moves it by", () => {
  const part = document.body.appendChild(document.createElement("div"));
  Object.defineProperties(part, { offsetLeft: { value: 12 }, offsetTop: { value: 76 } });
  expect(restOf(part)).toEqual({ x: 12, y: 76 });
  part.style.cssText = "position: relative; top: 50px";
  expect(restOf(part)).toEqual({ x: 12, y: 26 });
});

test("a part on its way in slows down, goes back out from where it is and stays there, and one that hasn't started stays out", () => {
  let next: (() => void) | undefined;
  let now = 1000;
  vi.stubGlobal("requestAnimationFrame", (step: () => void) => (next = step));
  Object.defineProperty(document, "timeline", { configurable: true, value: { get currentTime() { return now; } } });
  const move = (currentTime: number) => {
    const target = document.body.appendChild(document.createElement("div"));
    const back = { pause: () => {}, currentTime: -1, effect: { target } };
    target.animate = () => back as never;
    return { back, move: { currentTime, effect: { target, getKeyframes: () => [], getTiming: () => ({ delay: 500, duration: 400 }) } } as never };
  };
  const [comes, waits] = [move(700), move(300)];
  turnBack([comes.move, waits.move], 380);
  const seen = [comes.back.currentTime];
  while (next && seen.length < 100) {
    const step = next;
    next = undefined;
    now += 16;
    step();
    seen.push(comes.back.currentTime);
  }
  expect(seen[0]).toBe(200);
  expect(seen[1]).toBeGreaterThan(200); // still on its way in for a moment
  expect(Math.max(...seen.slice(1).map((at, i) => Math.abs(at - seen[i])))).toBeLessThan(17); // never faster than it came
  expect(seen.at(-1)).toBe(0);
  expect(seen.length * 16).toBeLessThan(480);
  expect(waits.back.currentTime).toBe(0);
});

test("a screen that closes before it has quite opened is measured and moved without what was left of that", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const screen = document.body.appendChild(document.createElement("div"));
  screen.dataset.open = "false";
  screen.getAnimations = () => [];
  let held = false; // what still moves holds the size that is measured
  const moves: { finish: () => void; cancel: ReturnType<typeof vi.fn> }[] = [];
  const heights: unknown[] = [];
  Object.defineProperty(screen, "offsetHeight", { get: () => (held || screen.dataset.open === "true" ? 500 : 200) });
  screen.animate = (frames) => {
    heights.push((frames as PropertyIndexedKeyframes).height);
    held = true;
    let [finish, fail] = [() => {}, () => {}];
    const finished = new Promise<void>((done, not) => ([finish, fail] = [done, not]));
    const move = { finished, finish, cancel: vi.fn(() => ((held = false), fail())) };
    moves.push(move);
    return move as never;
  };
  const settled = () => new Promise((done) => setTimeout(done));

  reshape(screen, true, 600);
  reshape(screen, false, 400);
  expect(heights).toEqual([["200px", "500px"], ["500px", "200px"]]);
  moves[0].finish();
  await settled();
  expect(screen.dataset.moving).toBe("");
  moves[1].finish();
  await settled();
  expect(screen.dataset.moving).toBeUndefined();
});
