// @vitest-environment happy-dom
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LOOK } from "@/lib/look";
import { type Pixels, sticker } from "@/lib/sticker";
import { SpriteScreen, type State } from "../sprite-screen";
import { scatter } from "./entrance";
import { readPhoto } from "./picture";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("../lineup/edge", () => ({ Edge: () => null }));
vi.mock("./coin", async (original) => ({ ...(await original<object>()), drawCoin: () => {} }));
vi.mock("../lineup/figure", async (original) => ({ ...(await original<object>()), load: async () => undefined }));
vi.mock("./name", () => ({ Name: () => null }));
vi.mock(import("./backdrops"), async (original) => ({ ...(await original()), loadScenery: async () => ({}) as never }));
vi.mock(import("./picture"), async (original) => ({ ...(await original()), readPixels: async () => SPRITE, readPhoto: vi.fn(), drawPicture: () => {}, pngPicture: async () => new ArrayBuffer(0) as never }));

/** Two colors, the one above the other. */
const SPRITE: Pixels = { width: 80, height: 80, data: new Uint8ClampedArray(80 * 80 * 4) };
for (let y = 30; y < 50; y++) for (let x = 35; x < 45; x++) SPRITE.data.set(y < 40 ? [201, 13, 77, 255] : [9, 143, 211, 255], (y * 80 + x) * 4);

const DONE: State = { step: "done", run: "1", sprite: "data:,", scaled: "data:,", until: "January 26, 2027", saved: false };
const PHOTO = Object.assign({ width: 400, height: 500 }) as HTMLCanvasElement;

let root: Root;
let body: HTMLElement;
let drawn: string[];
let moves: { cancelled: boolean; played: boolean; pill: boolean; delay?: number }[];
let still: boolean;
beforeEach(() => {
  [drawn, moves, still] = [[], [], false];
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: still && query.includes("reduce"), addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ImageData", class {});
  vi.stubGlobal("ResizeObserver", class { constructor(private heard: (entries: object[]) => void) {} observe = () => this.heard([{ contentRect: { width: 300, height: 400 } }]); disconnect = () => {}; });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  // Notes what is drawn. It gives no pixels back, because some browsers change a sprite's colors when they do (lib/png.ts).
  const context = new Proxy({}, {
    get: (_, name) => (name === "getImageData" ? () => { throw new Error("a canvas was read back"); } : () => void drawn.push(String(name))),
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 10, top: 20, x: 10, y: 20, width: 300, height: 400 } as DOMRect);
  Object.assign(HTMLElement.prototype, {
    animate(this: HTMLElement, _: unknown, how: KeyframeAnimationOptions | number) {
      const move = { cancelled: false, played: false, pill: this.matches("[data-pill]"), delay: typeof how === "object" ? how.delay : undefined };
      return { pause: () => moves.push(move) /* the controls wait for the picture */, play: () => (move.played = true), cancel: () => (move.cancelled = true), finish: () => {}, updatePlaybackRate: () => {}, finished: new Promise(() => {}) };
    },
    getAnimations: () => [],
  });
  vi.mocked(readPhoto).mockResolvedValue(PHOTO);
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
const show = (state: State, more: Partial<ComponentProps<typeof SpriteScreen>> = {}) =>
  act(async () => root.render(createElement(SpriteScreen, { state, photo: "blob:photo", left: 1, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {}, ...more })));
const stage = () => body.querySelector("[data-machine]")!.getAttribute("data-stage");
/** The canvas over the page. */
const over = () => document.querySelector("body > canvas");
const picture = () => body.querySelector<HTMLElement>("[data-finished] canvas")!;

test.each([["with the photo", "blob:photo"], ["after a reload, without one", undefined]])("after the wait %s the sprite falls, then travels while the picture is hidden, and leaves the finished screen as it is", async (_, photo) => {
  await show({ step: "drawing" }, { photo });
  await wait(100);
  expect(over()).toBeNull();
  await show(DONE, { photo });
  await wait(LOOK.pixelDrop / 2);
  expect(stage()).toBe("fall");
  expect(over()).not.toBeNull();
  expect(drawn).toContain("fillRect"); // the pixels in the air
  await wait(LOOK.fall + LOOK.rest);
  expect(stage()).toBe("arrive");
  expect(picture().style.visibility).toBe("hidden");
  expect(moves).toHaveLength(8); // the ones for a sprite without buddies, which controlsIn (move.ts) counts
  expect(moves.filter(({ pill }) => pill).map(({ delay }) => delay)).toEqual([LOOK.travel]); // once the sprite has landed
  await wait(50); // the photo or the meadow is read
  expect(moves.every(({ played }) => played)).toBe(true);
  await wait(LOOK.travel);
  expect(picture().style.visibility).toBe("");
  await wait(3000);
  expect(stage()).toBeNull();
  expect(over()).toBeNull();
});

test("a photo that never loads leaves neither the picture nor a control hidden", async () => {
  vi.mocked(readPhoto).mockReturnValue(new Promise(() => {}));
  await show({ step: "drawing" });
  await show(DONE);
  await wait(LOOK.fall + LOOK.rest + 100);
  expect(stage()).toBe("arrive");
  expect(moves.some(({ played }) => played)).toBe(false);
  await wait(4000);
  expect(picture().style.visibility).toBe("");
  expect(moves.length).toBeGreaterThan(0);
  expect(moves.every(({ cancelled }) => cancelled)).toBe(true);
});

test("a sprite that is there from the start has no entrance", async () => {
  await show(DONE);
  for (let i = 0; i < 20; i++) {
    expect(over()).toBeNull();
    expect(picture().style.visibility).toBe("");
    await wait(100);
  }
  expect(moves).toEqual([]);
});

test("with reduced motion the finished screen is there without a way to it", async () => {
  still = true;
  await show({ step: "drawing" });
  await show(DONE);
  await wait(LOOK.swap / 2 + 20);
  expect(stage()).toBe("arrive");
  expect(picture().style.visibility).toBe("");
  expect(moves).toEqual([]);
  expect(drawn).not.toContain("drawImage");
});

test.each([0, 30, 100])("mixed by %i%, every pixel of the sticker falls once, in its own color, and is down in time", (mixed) => {
  const made = sticker(SPRITE, 1, true);
  const { pixels } = scatter(made, { ...LOOK, scatter: mixed });
  const seen = Array.from({ length: made.width * made.height }, (_, i) => made.data[i * 4 + 3]).filter(Boolean).length;
  expect(new Set(pixels.map(({ x, y }) => `${x} ${y}`)).size).toBe(seen);
  expect(pixels).toHaveLength(seen);
  for (const { x, y, color } of pixels) {
    const [red, green, blue, alpha] = made.data.subarray((y * made.width + x) * 4);
    expect(color).toBe(`rgb(${red} ${green} ${blue} / ${alpha / 255})`);
  }
  expect(Math.max(...pixels.map(({ from }) => from)) + LOOK.pixelDrop).toBeLessThanOrEqual(LOOK.fall);
  if (!mixed) expect(pixels.map(({ y }) => y)).toEqual(pixels.map(({ y }) => y).sort((a, b) => b - a)); // the feet first
});
