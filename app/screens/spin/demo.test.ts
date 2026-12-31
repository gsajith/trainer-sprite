// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Pixels } from "@/lib/sticker";
import { drawPicture, type Picture } from "../../machine/picture";
import { BUDDY, LANDS } from "./demo";
import { SpinScreen } from "./spin-screen";

// The demo take on the real editor. In spin-screen.test.ts a stand-in takes the editor's place, and says yes to any press.
vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
// They paint on a canvas, which the fake DOM doesn't have.
vi.mock("../../lineup/edge", () => ({ Edge: () => createElement("img") }));
vi.mock("../../machine/slot", () => ({ Slot: () => createElement("i") }));
vi.mock("../../machine/entrance", async (load) => ({ ...(await load<object>()), Entrance: () => null }));
vi.mock("./soft", () => ({ soften: () => {} }));
vi.mock(import("../../machine/picture"), async (load) => {
  const pixels = (): Pixels => ({ width: 40, height: 60, data: new Uint8ClampedArray(40 * 60 * 4).fill(255) });
  return { ...(await load()), drawPicture: vi.fn(), pngPicture: async () => new Uint8Array(), readPixels: async () => pixels(), readCreature: async () => pixels(), readPhoto: async () => Object.assign(document.createElement("canvas"), { width: 1080, height: 1350 }) };
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  vi.stubGlobal("ResizeObserver", class {
    constructor(private heard: (entries: object[]) => void) {}
    observe = () => this.heard([{ contentRect: { width: 400, height: 500 } }]);
    disconnect = () => {};
  });
  vi.stubGlobal("ImageData", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ putImageData: () => {}, drawImage: () => {}, measureText: () => ({ width: 100 }) } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 400, 500));
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  Object.assign(HTMLImageElement.prototype, { decode: async () => {} });
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the demo take scales the sprite and drags it to its place, and the buddy beside it stays", async () => {
  const pair = { photo: "/mine.jpg", sprite: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAABQ" };
  const list = `data:application/json,${JSON.stringify({ results: [{ name: "mossy-pebble", url: "/7/" }] })}`;
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(SpinScreen, { landings: [pair, pair, pair, pair], passing: [], problems: [], query: { bare: "", take: "", demo: "", creature: "mossy-pebble" }, creatures: { list, pictures: "{id}.png" } })));
  /** Everybody's place once the take has made this step. The sprite is in front. */
  const after = async (what: string) => {
    for (let waited = 0; waited < 30_000 && window.__take?.at(-1)?.what !== what; waited += 20) await act(() => vi.advanceTimersByTimeAsync(20)); // the page changes only between two waits
    expect(window.__take?.at(-1)?.what).toBe(what);
    const [buddy, sprite] = (vi.mocked(drawPicture).mock.lastCall![1] as Picture).stickers.map(({ place }) => place);
    return { buddy, sprite };
  };

  expect(await after("photo")).toEqual({ buddy: BUDDY, sprite: LANDS });
  expect(await after("sprite, from")).toEqual({ buddy: BUDDY, sprite: { ...LANDS, times: 8 } });
  const { buddy, sprite } = await after("sprite, to");
  expect(buddy).toEqual(BUDDY);
  expect([sprite.x, sprite.y, sprite.times].map((value) => +value.toFixed(3))).toEqual([0.62, 0.66, 8]);
  await act(async () => root.unmount());
});
