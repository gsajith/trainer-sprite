// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { decode } from "@/lib/png";
import type { Pixels } from "@/lib/sticker";
import { Output } from "./output";
import { drawPicture, type Picture } from "./picture";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock(import("./picture"), async (load) => {
  // Everything that loads is one picture whose columns differ, so that a move shows.
  const pixels = (): Pixels => ({ width: 40, height: 40, data: Uint8ClampedArray.from({ length: 40 * 40 * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(i / 4) % 40)) });
  return { ...(await load()), drawPicture: vi.fn(), pngPicture: async () => new Uint8Array(), readPixels: async () => pixels(), readPhoto: async () => Object.assign(document.createElement("canvas"), { width: 1600, height: 900 }) };
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(private heard: (entries: object[]) => void) {}
    observe = () => this.heard([{ contentRect: { width: 270, height: 338 } }]);
    disconnect = () => {};
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ putImageData: () => {}, measureText: () => ({ width: 100 }) } as never);
  vi.stubGlobal("ImageData", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 270, height: 337.5 } as DOMRect);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SEEN = 70; // a row of the meadow below its plain sky
/** Where everything on the picture is drawn now. */
const drawn = () => {
  const { stickers, behind } = vi.mocked(drawPicture).mock.lastCall![1] as Picture;
  return JSON.stringify([stickers.map(({ place }) => place), behind && ("photo" in behind ? behind.place : "pixels" in behind && [...behind.pixels.data.subarray(SEEN * behind.pixels.width * 4, SEEN * behind.pixels.width * 4 + 80)])]);
};

/** The finished screen with a creature beside the sprite, so many scenes further than the photo. */
async function open(scene: number, moved?: Record<number, { x: number; y: number; times: number }>) {
  const place = document.body.appendChild(document.createElement("div"));
  const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
  await act(async () => createRoot(place).render(createElement(Output, { sprite: "sprite.png", photo: "photo.jpg", run: "run", creatures: { list: "list", pictures: "{id}.png" }, arranged: { buddies: [{ id: "1", name: "mossy pebble" }], moved } })));
  await settle();
  for (let i = 0; i < scene; i++) await act(async () => place.querySelector<HTMLElement>("[aria-label='Next scene']")!.click());
  await settle();
  return place;
}

const places = { 0: { x: 0.2, y: 0.8, times: 6 }, 1: { x: 0.8, y: 0.8, times: 6 } };
test.each([
  ["the sprite", 54, 270, 0],
  ["a creature", 216, 270, 0],
  ["the photo", 135, 60, 0],
  ["the meadow", 135, 60, 1],
])("a drag of %s is over once the button is up, even when the browser never said so", async (_, x, y, scene) => {
  const place = await open(scene, places);
  const point = (type: string, clientX: number, clientY: number, buttons: number) =>
    act(async () => void place.querySelector("canvas[role=img]")!.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerId: 1, clientX, clientY, buttons })));

  const before = drawn();
  await point("pointerdown", x, y, 1);
  await point("pointermove", x + 30, y, 1);
  const dragged = drawn();
  expect(dragged).not.toBe(before);

  // Released outside the window, where some browsers send no "pointerup".
  await point("pointermove", x + 60, y, 0);
  await point("pointermove", x - 40, y, 0);
  expect(drawn()).toBe(dragged);

  await point("pointerdown", x + 30, y, 1);
  await point("pointermove", x, y, 1);
  expect(drawn()).not.toBe(dragged); // and the next drag works
});

/** The edges of all that the sprite and the creature have themselves, without outline and shadow, in the saved PNG and in the vector. */
async function art() {
  const { pngPicture, vectorPicture } = await vi.importActual<typeof import("./picture")>("./picture");
  const picture = vi.mocked(drawPicture).mock.lastCall![1] as Picture;
  const { width, data } = await decode(new Uint8Array(await new Blob([await pngPicture(picture, picture.size)]).arrayBuffer()));
  const png = new Set<string>();
  for (let i = 0; i < data.length; i += 4) {
    const own = data[i] < 40 && data[i] === data[i + 1] && data[i] === data[i + 2];
    if (own && data[i] !== data[i - 4]) png.add(`${data[i]} at ${(i / 4) % width}, ${Math.floor(i / 4 / width)}`);
  }
  const svg = [...vectorPicture(picture)!.matchAll(/translate\((\S+) (\S+)\) scale\((\S+)\)">(.*?)<\/g>/g)].flatMap(([, left, top, times, rects]) =>
    [...rects.matchAll(/x="(\d+)" y="(\d+)" width="1" height="1" fill="rgb\((\d+),\3,\3\)"/g)].map(([, x, y, color]) => `${color} at ${(+left + +x * +times).toFixed(1)}, ${(+top + +y * +times).toFixed(1)}`),
  );
  return { png: [...png].join(), svg: svg.join() };
}

test.each([["where they start", undefined], ["moved", places]])("the shadow comes and goes without moving the sprite or a creature: %s", async (_, moved) => {
  const place = await open(3, moved); // on the plain color
  const before = await art();
  expect(before.png.length).toBeGreaterThan(1000);
  expect(before.svg.length).toBeGreaterThan(1000);
  await act(async () => place.querySelector<HTMLElement>("[aria-label='Shadow']")!.click());
  const after = await art();
  expect([after.png === before.png, after.svg === before.svg]).toEqual([true, true]); // a list of them all would take a minute to print
});

test.each([["where they start", undefined], ["moved", places]])("the outline grows around the sprite and a creature, which keep their size and place: %s", async (_, moved) => {
  const place = await open(3, moved);
  const before = await art();
  const slider = place.querySelector<HTMLInputElement>("input[aria-label='Outline']")!;
  for (const outline of [0, 2, 3]) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, String(outline));
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const after = await art();
    expect([outline, after.png === before.png, after.svg === before.svg]).toEqual([outline, true, true]);
  }
});

test("in a drawing, the stickers lie on whole pixels, or its viewer would round their edges in another way than the PNG", async () => {
  await open(3, { 0: { x: 0.2137, y: 0.8011, times: 6 }, 1: { x: 0.7779, y: 0.7003, times: 8 } });
  const { vectorPicture } = await vi.importActual<typeof import("./picture")>("./picture");
  const places = [...vectorPicture(vi.mocked(drawPicture).mock.lastCall![1] as Picture)!.matchAll(/translate\((\S+) (\S+)\)/g)].flatMap(([, x, y]) => [+x, +y]);
  expect(places.length).toBeGreaterThan(8);
  expect(places.filter((at) => !Number.isInteger(at))).toEqual([]);
});
