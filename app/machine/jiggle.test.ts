// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LOOK } from "@/lib/look";
import { SPARE } from "./move";
import { Output } from "./output";
import { drawPicture, type Picture, pngPicture } from "./picture";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("./name", () => ({ Name: () => null }));
vi.mock(import("./backdrops"), async (load) => ({ ...(await load()), loadScenery: async () => ({}) as never }));
vi.mock(import("./picture"), async (load) => ({
  ...(await load()),
  drawPicture: vi.fn(),
  pngPicture: vi.fn(async () => new Uint8Array(1)),
  vectorPicture: () => undefined,
  readPixels: async () => ({ width: 80, height: 80, data: new Uint8ClampedArray(80 * 80 * 4).fill(255) }),
  readPhoto: async () => Object.assign(document.createElement("canvas"), { width: 1080, height: 1350 }),
}));

const { jiggleAfter, jiggleEvery, jiggles, jiggleTime, jiggleHeight } = LOOK;
let root: Root;
let body: HTMLElement;
let still: boolean;
/** The place the sprite rests at, and when it was drawn higher than that, and by how many of its own pixels. */
let rest: number;
let ups: { t: number; up: number }[];

beforeEach(() => {
  still = false;
  ups = [];
  rest = NaN;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: still, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(private heard: (entries: object[]) => void) {}
    observe = () => this.heard([{ contentRect: { width: 400, height: 500 } }]);
    disconnect = () => {};
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 500));
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  URL.createObjectURL = () => "blob:file";
  URL.revokeObjectURL = () => {};
  vi.mocked(pngPicture).mockClear();
  vi.mocked(drawPicture).mockReset().mockImplementation((canvas, { stickers: [{ place }], size }: Picture) => {
    void canvas.width; // as the real one, it needs its canvas
    if (Number.isNaN(rest)) rest = place.y;
    const up = ((rest - place.y) * size.height) / place.times;
    if (up > 0.001) ups.push({ t: performance.now(), up });
  });
  body = document.body.appendChild(document.createElement("div"));
  root = createRoot(body);
});
afterEach(async () => {
  await act(async () => root.unmount());
  body.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const wait = (time: number) => act(() => vi.advanceTimersByTimeAsync(time));
const show = (stage?: "arrive") => act(async () => root.render(createElement(Output, { sprite: "/sprite.png", run: "1", photo: "blob:photo", stage })));
/** When each jiggle began, in milliseconds since `from`. */
const starts = (from: number) => ups.filter(({ t }, i) => !i || t - ups[i - 1].t > jiggleTime).map(({ t }) => t - from);
const soon = (times: number[], wanted: number[]) => {
  expect(times).toHaveLength(wanted.length);
  times.forEach((time, i) => expect(Math.abs(time - wanted[i])).toBeLessThan(60));
};
const ALL = jiggleAfter + (jiggles + 2) * jiggleEvery;

test("left alone, the sprite jumps three times and lands where it stood, and its file stays as it was", async () => {
  await show();
  const from = performance.now();
  await wait(ALL);
  soon(starts(from), [3000, 8000, 13000]);
  const highest = Math.max(...ups.map(({ up }) => up));
  expect(highest).toBeGreaterThan(jiggleHeight / 2);
  expect(highest).toBeLessThanOrEqual(jiggleHeight);
  expect(vi.mocked(drawPicture).mock.lastCall![1].stickers[0].place.y).toBe(rest);
  expect(pngPicture).toHaveBeenCalledTimes(1);
  expect(vi.mocked(pngPicture).mock.lastCall![0].stickers[0].place.y).toBe(rest);
});

test("after the arrival it counts from the last control, and during it there is none", async () => {
  await show("arrive");
  await wait(ALL); // the video's take stays there
  expect(ups).toEqual([]);
  await show();
  const from = performance.now() - SPARE; // the arrival ends this long after its last control is in
  await wait(ALL);
  soon(starts(from), [3000, 8000, 13000]);
});

test("leaving the page in the middle of a jump draws nothing more", async () => {
  await show();
  await wait(jiggleAfter + jiggleTime / 4);
  expect(ups).not.toEqual([]);
  vi.mocked(drawPicture).mockClear();
  await act(async () => root.render(null));
  expect(drawPicture).not.toHaveBeenCalled();
});

test("with reduced motion the files don't wait for a way that nobody sees", async () => {
  still = true;
  await show("arrive");
  await wait(LOOK.swap / 2 + 250);
  expect(pngPicture).toHaveBeenCalledTimes(1);
});

test("with reduced motion there is none", async () => {
  still = true;
  await show();
  await wait(ALL);
  expect(ups).toEqual([]);
});

const point = (type: string, x: number, y: number) => body.querySelector("canvas[tabindex]")!.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true }));
const press = (label: string) => body.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click();
const slide = (label: string, value: number) => {
  const input = body.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(value));
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
/** The sprite's middle: 6 percent of the picture stay free below it. */
const middle = () => {
  const { place } = vi.mocked(drawPicture).mock.lastCall![1].stickers[0];
  return [place.x * 400, place.y * 500] as const;
};

test.each<[string, () => void]>([
  ["a finger on the sprite, even without moving it", () => (point("pointerdown", ...middle()), point("pointerup", ...middle()))],
  ["its size", () => slide("Scale sprite", 8)],
  ["its flip", () => press("Flip sprite")],
  ["its outline, and back again", () => slide("Outline", 3)],
  ["its shadow", () => press("Shadow")],
])("%s ends it for good", async (what, touch) => {
  await show();
  await wait(jiggleAfter + jiggleTime + 500);
  expect(starts(0)).toHaveLength(1);
  await act(async () => touch());
  if (what.includes("back again")) await act(async () => slide("Outline", 1));
  ups = [];
  rest = vi.mocked(drawPicture).mock.lastCall![1].stickers[0].place.y;
  await wait(ALL);
  expect(ups).toEqual([]);
});

test("moving only the photo doesn't end it, and the frame around the photo stays during a jump", async () => {
  await show();
  await wait(500);
  await act(async () => {
    point("pointerdown", 20, 20);
    point("pointermove", 30, 30);
    point("pointerup", 30, 30);
  });
  vi.mocked(drawPicture).mockClear();
  await wait(ALL);
  expect(starts(0)).toHaveLength(jiggles);
  expect(new Set(vi.mocked(drawPicture).mock.calls.map(([, , , selected]) => selected))).toEqual(new Set(["behind"]));
});
