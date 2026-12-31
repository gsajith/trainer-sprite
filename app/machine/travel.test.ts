// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Pixels } from "@/lib/sticker";
import { LOOK } from "@/lib/look";
import type { Picture } from "./picture";
import { fly, inFlight, onTile, placeOn } from "./travel";

vi.mock("./picture", () => ({ corner: ({ at }: { at: object }) => at }));

const image = Object.assign(document.createElement("canvas"), { width: 20, height: 40 });
const [tile, there] = [{ x: 10, y: 500, width: 40, height: 80 }, { x: 100, y: 100, width: 80, height: 160 }];
let next: (() => void)[];
beforeEach(() => {
  next = [];
  vi.stubGlobal("requestAnimationFrame", (one: () => void) => next.push(one));
  vi.stubGlobal("cancelAnimationFrame", () => (next = []));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: () => () => {}, set: () => true }) as never);
});
afterEach(() => vi.unstubAllGlobals());

test("the image covers the sprite in its tile, with its outline around that", () => {
  // 16 of its own pixels are 32 wide there, and the image has 2 more on each side.
  expect(onTile(image, { x: 100, y: 100, width: 32, height: 72 }, 16)).toEqual({ x: 96, y: 96, width: 40, height: 80 });
});

test("it lands where the maker's sprite is on the picture, not on a buddy", () => {
  const sticker = (x: number, key?: number) => ({ key, whole: { width: 20, height: 40 } as Pixels, at: { x, y: 60, times: 2 } });
  const picture = { size: { width: 400, height: 500 }, behind: undefined, stickers: [sticker(300, 1), sticker(100)] } as unknown as Picture;
  expect(placeOn(picture, { x: 10, y: 20, width: 200, height: 250 })).toEqual({ x: 60, y: 50, width: 20, height: 40 });
});

test("it starts on the one place, ends on the other and is on a canvas of its own until it has landed", () => {
  let at = 0;
  const land = fly({ path: "/sprite/one", image, from: tile, to: () => there, time: 900, clock: () => at, open: (now) => now, back: false });
  expect(inFlight()).toMatchObject({ at: tile, open: 0 });
  at = 0.5;
  next.pop()!();
  expect(inFlight()!.at).toEqual({ x: 55, y: 300 - LOOK.lift, width: 60, height: 120 });
  at = 1;
  next.pop()!();
  expect(inFlight()).toMatchObject({ at: there, open: 1 });
  expect(document.querySelectorAll("canvas[data-travels]")).toHaveLength(1);
  land();
  expect([document.querySelectorAll("canvas[data-travels]").length, inFlight(), next.length]).toEqual([0, undefined, 0]);
});
