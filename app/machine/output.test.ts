// @vitest-environment happy-dom
import { inflateSync } from "node:zlib";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { encode } from "@/lib/png";
import { photoBox, WHOLE } from "@/lib/scene";
import type { Pixels } from "@/lib/sticker";
import { SCREENS } from "../screens/states";
import { SceneRow } from "../screens/spin/scene-row";
import { Output } from "./output";
import { drawPicture, pngPicture } from "./picture";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock(import("./picture"), async (load) => {
  const real = await load();
  return { ...real, drawPicture: vi.fn(real.drawPicture), pngPicture: vi.fn(real.pngPicture) }; // to see what is drawn, and when a file starts, because it takes a while on a busy computer
});

// The fake DOM has no canvas and loads no picture. This canvas does what the editor asks of one: it takes a photo, of any size, whose left half is
// red and right half blue, and gives its pixels back. Everything else on a picture comes from the page's own code, down to the PNG.
type Matrix = [number, number, number];
let photo: { width: number; height: number };
let readBack: number;
/** Holds back the photo, the meadow's pictures or the buddies until it is done. */
let slow: { photo?: Promise<void>; meadow?: Promise<void>; buddy?: Promise<void> };
const RED = [250, 0, 0, 255];
const BLUE = [0, 0, 250, 255];

function context(canvas: HTMLCanvasElement) {
  let across: Matrix = [1, 1, 0]; // times across, times down, and how far to the right
  let drawn: ((x: number) => number[]) | undefined;
  return {
    scale: (x: number, y: number) => (across = [across[0] * x, across[1] * y, across[2]]),
    transform: (a: number, _b: number, _c: number, _d: number, right: number) => (across = [across[0] * a, across[1], across[2] + right * across[0]]),
    resetTransform: () => (across = [1, 1, 0]),
    putImageData: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    measureText: () => ({ width: 100 }),
    drawImage: (from: { width: number }, x: number, _y: number, width = 0) => {
      if (!width || from.width !== photo.width) return;
      const [times, , right] = across;
      drawn = (at) => ((at + 0.5 - right) / times < x + width / 2 ? RED : BLUE);
    },
    getImageData: () => {
      readBack++;
      const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
      const row = Array.from({ length: canvas.width }, (_, x) => drawn!(x)).flat();
      for (let y = 0; y < canvas.height; y++) data.set(row, y * row.length);
      return { width: canvas.width, height: canvas.height, data };
    },
  };
}

const DOT = [10, 200, 30, 255];
const HAND = [200, 10, 200, 255];
/** 10 by 20, with a hand on its left side only. */
const figure = (own: number[], hand: number[]) => {
  const data = new Uint8ClampedArray(80 * 80 * 4);
  for (let y = 30; y < 50; y++) for (let x = 35; x < 45; x++) data.set(x < 37 ? hand : own, (y * 80 + x) * 4);
  return encode({ width: 80, height: 80, data });
};
/** Green, with a purple hand. */
const sprite = async () => `data:image/png;base64,${Buffer.from(await figure(DOT, HAND)).toString("base64")}`;

/** A made-up collection, in which each creature has a color of its own. */
const creatures = { list: "/creatures", pictures: "/creature/{id}.png" };
const BUDDIES = [{ id: "1", name: "mossy pebble" }, { id: "2", name: "sunny acorn" }];
const colorOf = (id: string) => [101 + Number(id), 57, 3, 255];

const sent = vi.fn();
let files: Map<string, Blob>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  photo = { width: 1600, height: 2133 };
  readBack = 0;
  slow = {};
  files = new Map();
  sent.mockClear();
  vi.stubGlobal("ImageData", class {});
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("Image", class { naturalWidth = photo.width; naturalHeight = photo.height; onload = () => {}; decode = async () => {}; set src(_: string) { setTimeout(async () => (await slow.photo, this.onload())); } });
  vi.stubGlobal("ResizeObserver", class {
    constructor(private heard: (entries: object[]) => void) {}
    observe = () => this.heard([{ contentRect: { width: 270, height: 338 } }]);
    disconnect = () => {};
  });
  const real = fetch;
  // The site's own pictures have no address here, so each of them is a small white one.
  const own = async () => (await slow.meadow, new Response((await encode({ width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4).fill(255) })) as BodyInit));
  const buddy = async (id: string) => (await slow.buddy, id === "0" ? new Response("", { status: 404 }) : new Response((await figure(colorOf(id), colorOf(id))) as BodyInit));
  vi.stubGlobal("fetch", (url: string, more?: RequestInit) => (sent("fetch", url, more), url?.startsWith("data:") ? real(url, more) : url?.startsWith("/creature/") ? buddy(url.match(/\d+/)![0]) : own()));
  vi.spyOn(XMLHttpRequest.prototype, "open").mockImplementation((...all) => sent("xhr", ...all));
  Object.assign(navigator, { sendBeacon: (...all: unknown[]) => sent("beacon", ...all) });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return context(this) as never;
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 270, height: 337.5 } as DOMRect);
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    const url = `blob:${files.size}`;
    files.set(url, blob as Blob);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Reads a PNG that `encode` made, in which each row is its difference from the one above. The page's own reader takes over ten times as long, and this file reads about 50 pictures. */
function decode(file: Buffer): Pixels {
  const [width, height] = [file.readUInt32BE(16), file.readUInt32BE(20)];
  const body = file.indexOf("IDAT") + 4;
  const raw = inflateSync(file.subarray(body, body + file.readUInt32BE(body - 8)));
  const long = width * 4;
  const data = new Uint8ClampedArray(long * height);
  for (let y = 0, from = 0, to = 0; y < height; y++) {
    if (raw[from++] !== 2) throw new Error("not a row of ours");
    for (const end = to + long; to < end; to++) data[to] = (raw[from++] + (y ? data[to - long] : 0)) & 255;
  }
  return { width, height, data };
}

/** The finished screen, with a photo unless told otherwise. */
async function open(more: Partial<Parameters<typeof Output>[0]> = { photo: "blob:the-photo" }, loaded = true) {
  const body = document.body.appendChild(document.createElement("div"));
  const source = await sprite();
  await act(async () => createRoot(body).render(createElement(Output, { sprite: source, run: "1", onNew: () => {}, ...more })));
  const find = <T extends HTMLElement>(label: string) => body.querySelector<T>(`[aria-label="${label}"]`)!;
  const canvas = body.querySelector("canvas[tabindex]") as HTMLCanvasElement;
  const link = (name: string) => body.querySelector<HTMLAnchorElement>(`a[download="spritebooth.${name}"]`)!;
  const wait = async () => {
    await act(async () => {}); // the change has taken the old files away
    for (const end = Date.now() + 5000; link("png").getAttribute("aria-disabled") !== "false" && Date.now() < end; ) await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(link("png").getAttribute("aria-disabled")).toBe("false");
  };
  const page = {
    body, canvas, find, link,
    press: (label: string) => act(async () => find(label).click()),
    slide: (label: string, value: number) =>
      act(async () => {
        const input = find<HTMLInputElement>(label);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(value));
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }),
    key: (key: string, shiftKey = false) => act(async () => void canvas.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }))),
    /** The PNG that a press on the key saves now. */
    png: async () => (await wait(), decode(Buffer.from(await files.get(link("png").getAttribute("href")!)!.arrayBuffer()))),
    svg: async () => (await wait(), files.get(link("svg").getAttribute("href")!)?.text()),
    /** What is on the page now, and how large. */
    drawn: () => {
      const { stickers, behind } = vi.mocked(drawPicture).mock.lastCall![1];
      return { sprite: stickers[0].place.times, photo: behind && "photo" in behind ? behind.place.zoom : undefined };
    },
    /** Changes the photo with its own keys, and gives them back to the sprite. */
    onPhoto: async (change: () => Promise<void>) => (await page.key("Enter", true), await change(), await page.key("Enter", true)),
  };
  if (loaded) await wait();
  return page;
}

const at = ({ width, data }: Pixels, x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
/** Where a color is in a picture, from its first pixel to its last. */
function area({ width, height, data }: Pixels, color: number[]) {
  const all = new Uint32Array(data.buffer);
  const [wanted] = new Uint32Array(Uint8Array.from(color).buffer);
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let i = all.indexOf(wanted); i >= 0; i = all.indexOf(wanted, i + 1)) {
    const x = i % width;
    if (x < left) left = x;
    if (x >= right) right = x + 1;
    top = Math.min(top, Math.floor(i / width));
    bottom = Math.floor(i / width) + 1;
  }
  return { left, top, right, bottom };
}

test("the sprite keeps its size and place from scene to scene, at the start and once it was changed", async () => {
  const page = await open();
  for (const change of [async () => {}, async () => (await page.slide("Scale sprite", 8), await page.key("ArrowLeft"), await page.key("ArrowUp"))]) {
    await change();
    const places = (picture: Pixels) => [picture.width, picture.height, area(picture, DOT), area(picture, HAND)];
    const start = places(await page.png());
    for (const scene of ["meadow", "night", "color", "clear", "photo"]) {
      await page.press("Next scene");
      if (scene !== "clear") expect(places(await page.png()), scene).toEqual(start);
    }
  }
});

test("with nothing behind it, the sprite is saved cut close, and clear around it", async () => {
  const page = await open();
  await page.press("Scene before");
  const cut = await page.png();
  expect([cut.width, cut.height]).toEqual([860, 860]); // the sprite's 80, an outline of 1 and the shadow's 2 on every side, ten times
  expect(at(cut, 0, 0)).toEqual([0, 0, 0, 0]);
  expect(area(cut, HAND)).toEqual({ left: 380, top: 330, right: 400, bottom: 530 });
  expect(await page.svg()).toContain('viewBox="0 0 860 860"');
});

test("the sprite and the photo each turn round in the file, on their own", async () => {
  const page = await open();
  const first = await page.png();
  expect([at(first, 0, 0), at(first, 1079, 0)]).toEqual([RED, BLUE]);
  expect(area(first, HAND).left).toBeLessThan(area(first, DOT).left);

  await page.press("Flip sprite");
  const turned = await page.png();
  expect(area(turned, HAND).left).toBeGreaterThan(area(turned, DOT).left);
  expect(at(turned, 0, 0)).toEqual(RED);

  await page.onPhoto(() => page.press("Flip photo"));
  const both = await page.png();
  expect([at(both, 0, 0), at(both, 1079, 0)]).toEqual([BLUE, RED]);
  expect(area(both, HAND)).toEqual(area(turned, HAND));
});

test("a small photo's picture is saved no larger than the photo, zoomed in or not", async () => {
  photo = { width: 400, height: 500 };
  const page = await open();
  const { width, height } = await page.png();
  expect([width, height]).toEqual([400, 500]);
  await page.onPhoto(() => page.slide("Scale photo", 3));
  await page.press("Square picture");
  const square = await page.png();
  expect([square.width, square.height]).toEqual([400, 400]);
  await page.press("Next scene");
  expect((await page.png()).width).toBe(1080);
});

test("no photo can be saved as a vector, and every other scene can", async () => {
  const page = await open();
  await page.png();
  expect(page.link("svg").getAttribute("aria-disabled")).toBe("true");
  expect(page.link("svg").getAttribute("href")).toBe("#");
  expect(page.link("svg").textContent).toContain("Photo bg");
  for (const scene of ["meadow", "night", "color", "clear"]) {
    await page.press("Next scene");
    expect(await page.svg(), scene).toMatch(/^<svg/);
    expect(page.link("svg").getAttribute("aria-disabled")).toBe("false");
    expect(page.link("svg").textContent).toBe("Save as vector");
  }
});

test.each([
  { what: "photo", more: { photo: "blob:the-photo" }, ground: RED },
  { what: "meadow", more: {}, ground: [255, 255, 255, 255] },
  { what: "buddy", more: { creatures, arranged: { buddies: BUDDIES } }, ground: [255, 255, 255, 255] },
] as const)("nothing can be saved until the $what is there", async ({ what, more, ground }) => {
  let arrive = () => {};
  slow[what] = new Promise((done) => (arrive = done));
  vi.mocked(pngPicture).mockClear();
  const page = await open(more, false);
  for (let i = 0; i < 8; i++) await act(() => new Promise((done) => setTimeout(done, 60))); // each shows what has loaded, and the files start 200 ms after that
  expect(pngPicture).not.toHaveBeenCalled();
  for (const name of ["png", "svg"]) expect([page.link(name).getAttribute("aria-disabled"), page.link(name).getAttribute("href")]).toEqual(["true", "#"]);
  arrive();
  expect(at(await page.png(), 0, 1349)).toEqual(ground);
});

test("on /screens, the finished screen whose pictures never arrive has its save keys off", async () => {
  vi.mocked(pngPicture).mockClear();
  const screen = SCREENS.find((one) => one.id === "done-held")!;
  if (!("page" in screen)) throw new Error("not a page");
  const example = await sprite();
  const body = document.body.appendChild(document.createElement("div"));
  await act(async () => createRoot(body).render(screen.page({ pairs: [{ photo: "", sprite: example }], sprite: example, scaled: example, list: [], creatures, low: { photo: "blob:the-photo", person: { top: 0, bottom: 1, left: 0, right: 1 } } })));
  for (let i = 0; i < 8; i++) await act(() => new Promise((done) => setTimeout(done, 60))); // long enough for files, if anything had loaded
  expect(sent).not.toHaveBeenCalled(); // the sprite and the scenery aren't even asked for
  await act(async () => void body.querySelector("canvas[tabindex]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true })));
  expect(body.querySelector('[aria-label="Scale photo"]')).toBeNull(); // nor is the photo there
  expect(pngPicture).not.toHaveBeenCalled();
  const links = [...body.querySelectorAll("a[download]")];
  expect(links.map((link) => [link.getAttribute("aria-disabled"), link.getAttribute("href")])).toEqual([["true", "#"], ["true", "#"]]);
  expect(body.querySelector("[role=alert]")!.textContent).toBe("");
});

test("a photo or a meadow that doesn't load is no scene, and a sprite that doesn't load says so", async () => {
  const scenes = async (page: Awaited<ReturnType<typeof open>>) => {
    const names = new Set();
    for (let i = 0; i < 5; i++) {
      await page.press("Next scene");
      names.add(page.body.querySelector("[aria-live=polite]")!.textContent);
    }
    return [...names];
  };
  photo = { width: 0, height: 0 };
  const noPhoto = await open();
  expect(noPhoto.find("Picture in the photo's shape")).toBeNull();
  expect(at(await noPhoto.png(), 0, 1349)).toEqual([255, 255, 255, 255]);
  expect(await scenes(noPhoto)).toEqual(["Meadow at night", "Plain color", "Transparent", "Meadow"]);

  slow.meadow = Promise.reject(new Error("no connection"));
  slow.meadow.catch(() => {});
  const noMeadow = await open({});
  expect(noMeadow.find("Color 1")).not.toBeNull();
  expect(at(await noMeadow.png(), 0, 1349)).toEqual(at(await noMeadow.png(), 0, 0));
  expect(await scenes(noMeadow)).toEqual(["Transparent", "Plain color"]);

  const alert = (page: typeof noMeadow) => page.body.querySelector("[role=alert]")!.textContent;
  expect(alert(noMeadow)).toBe("");
  const noSprite = await open({ sprite: "data:image/png;base64,AAAA" }, false);
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(alert(noSprite)).toBe("Your sprite didn't load. Reload the page.");
});

test("Reset puts sizes, places, flips and the scene back, keeps the rest, and is gone after", async () => {
  const page = await open();
  await page.slide("Outline", 2);
  await page.press("Shadow");
  await page.press("Square picture");
  expect(page.find("Reset the picture")!.inert).toBe(true); // it stays to shrink away
  const start = await page.png();
  for (const change of [
    () => page.slide("Scale sprite", 10),
    () => page.onPhoto(() => page.slide("Scale photo", 2)),
    () => page.key("ArrowLeft"),
    () => page.key("ArrowLeft", true),
    () => page.press("Flip sprite"),
    () => page.onPhoto(() => page.press("Flip photo")),
    () => page.press("Next scene"),
  ])
    await change();
  await page.press("Reset the picture");
  expect(page.find("Reset the picture")!.inert).toBe(true); // it stays to shrink away
  expect(document.activeElement).toBe(page.canvas);
  const after = await page.png();
  expect([after.width, after.height]).toEqual([1080, 1080]);
  expect(Buffer.from(after.data).equals(Buffer.from(start.data))).toBe(true);
  expect(page.find<HTMLInputElement>("Outline").value).toBe("2");
  expect(["Shadow", "Square picture"].map((label) => page.find(label).getAttribute("aria-pressed"))).toEqual(["false", "true"]);
});

test("the arrow keys move the sprite, and with Shift the photo", async () => {
  const page = await open();
  await page.onPhoto(() => page.slide("Scale photo", 2));
  const edge = (picture: Pixels) => area(picture, RED).right;
  const start = await page.png();
  await page.key("ArrowRight", true);
  const photoMoved = await page.png();
  expect(edge(photoMoved)).toBeGreaterThan(edge(start));
  expect(area(photoMoved, HAND)).toEqual(area(start, HAND));
  await page.key("ArrowDown");
  const both = await page.png();
  expect(edge(both)).toBe(edge(photoMoved));
  expect(area(both, HAND).top).toBeGreaterThan(area(start, HAND).top);
});

/** The page's own point over the middle of the sprite, on a canvas of 270 for the picture's 1080. */
const over = (picture: Pixels) => {
  const { left, right, top, bottom } = area(picture, DOT);
  return { clientX: (left + right) / 8, clientY: (top + bottom) / 8 };
};

test("a pinch on a trackpad scales the sprite under the pointer or else the photo, and the page never zooms", async () => {
  const page = await open();
  await page.slide("Scale sprite", 8);
  const middle = over(await page.png());
  const corner = { clientX: 5, clientY: 5 };
  let now = 0;
  const wheel = async (where: object, deltaY: number, more: object = { ctrlKey: true }) => {
    const event = Object.assign(new Event("wheel", { bubbles: true, cancelable: true }), { deltaY, deltaMode: 0, DOM_DELTA_LINE: 1, ...where, ...more });
    Object.defineProperty(event, "timeStamp", { value: (now += 1000) });
    await act(async () => void page.canvas.dispatchEvent(event));
    return event.defaultPrevented;
  };
  const start = page.drawn();
  expect(await wheel(middle, -10)).toBe(true);
  expect(page.drawn()).toEqual(start); // the sprite's size goes in steps, and a small turn isn't one yet
  expect(await wheel(middle, -10)).toBe(true);
  expect(page.drawn()).toEqual({ ...start, sprite: 10 });
  expect(await wheel(corner, -10)).toBe(true);
  const both = page.drawn();
  expect(both.sprite).toBe(10);
  expect(both.photo).toBeGreaterThan(start.photo!);

  // A turn without the pinch scrolls the page, unless it is over a photo that can still change.
  expect(await wheel(middle, -10, {})).toBe(false);
  expect(page.drawn()).toEqual(both);
  expect(await wheel(corner, 10, {})).toBe(true);
  expect(page.drawn().photo).toBeCloseTo(1, 6);
  await wheel(corner, 1, {}); // to the smallest size, if a rounding left it just above
  expect(await wheel(corner, 10, {})).toBe(false);

  // Safari has events of its own, whose scale counts from the start.
  const { photo } = page.drawn();
  const gesture = async (type: string, scale: number) => {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, ...middle });
    await act(async () => void page.canvas.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
  };
  for (const [type, scale] of [["gesturestart", 1], ["gesturechange", 1.5], ["gesturechange", 2]] as const) await gesture(type, scale);
  expect(page.drawn()).toEqual({ sprite: 20, photo });
});

test("a finger or the mouse moves what it is on, and two fingers scale it", async () => {
  const page = await open();
  await page.onPhoto(() => page.slide("Scale photo", 2));
  await page.slide("Scale sprite", 8);
  const start = await page.png();
  const middle = over(start);
  const point = (type: string, pointerId: number, clientX: number, clientY: number) =>
    act(async () => void page.canvas.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerId, clientX, clientY })));
  await point("pointerdown", 1, middle.clientX, middle.clientY);
  await point("pointermove", 1, middle.clientX - 10, middle.clientY - 20);
  const moved = await page.png();
  expect(area(start, DOT).left - area(moved, DOT).left).toBe(40);
  expect(area(start, DOT).top - area(moved, DOT).top).toBe(80);
  expect(area(moved, RED).right).toBe(area(start, RED).right);

  await point("pointerdown", 2, middle.clientX - 10, middle.clientY + 20);
  await point("pointermove", 2, middle.clientX - 10, middle.clientY + 40);
  expect(page.drawn().sprite).toBe(12);
  await point("pointerup", 1, 0, 0);
  await point("pointerup", 2, 0, 0);

  const pinched = await page.png();
  await point("pointerdown", 1, 5, 5);
  await point("pointermove", 1, 15, 5);
  const last = await page.png();
  expect(area(last, RED).right).toBeGreaterThan(area(pinched, RED).right);
  expect(area(last, DOT)).toEqual(area(pinched, DOT));
});

test("editing and saving send nothing: the only requests get the sprite and the site's own pictures", async () => {
  const page = await open();
  await page.slide("Scale sprite", 6);
  await page.onPhoto(() => page.slide("Scale photo", 2));
  await page.onPhoto(() => page.press("Flip photo"));
  for (let i = 0; i < 5; i++) await page.press("Next scene");
  await page.png();
  page.link("png").addEventListener("click", (event) => event.preventDefault());
  await act(async () => page.link("png").click());
  expect(sent).toHaveBeenCalled();
  for (const [how, url, more] of sent.mock.calls) {
    expect(how).toBe("fetch");
    expect(more).toBeUndefined();
    expect(String(url ?? "")).toMatch(/^(data:image\/png|\/|$)/);
    expect(String(url)).not.toContain("blob:");
  }
});

test("no color of the sprite is read from a canvas, because some browsers change what they give back", async () => {
  const page = await open({});
  for (let i = 0; i < 4; i++) {
    await page.png();
    await page.press("Next scene");
  }
  expect(readBack).toBe(0); // only a photo is
});

test("the fake canvas puts the photo's middle where the editor does", async () => {
  const page = await open();
  const box = photoBox(WHOLE, photo, { width: 1080, height: 1350 });
  expect(area(await page.png(), RED).right).toBeCloseTo(box.x + box.width / 2, -1);
});

test("the buddies are in both files with their exact colors, on every scene, and none of them is read from a canvas", async () => {
  const page = await open({ photo: "blob:the-photo", creatures, arranged: { buddies: BUDDIES } });
  for (const scene of ["meadow", "night", "color", "clear"]) {
    await page.press("Next scene");
    const [png, svg] = [await page.png(), await page.svg()];
    for (const color of [DOT, HAND, ...BUDDIES.map(({ id }) => colorOf(id))]) {
      const { left, right, top, bottom } = area(png, color);
      expect([scene, right - left > 5, bottom - top > 5]).toEqual([scene, true, true]);
      expect(svg, scene).toContain(`fill="rgb(${color.slice(0, 3)})"`);
    }
  }
  expect(readBack).toBe(1); // the photo's, on the first scene
});

test("the demo take's line for the scenes takes the place of the arrows on the picture, and its lamp follows them", async () => {
  const page = await open({ photo: "blob:the-photo", sceneRow: SceneRow });
  const lit = () => [...page.body.querySelectorAll("[data-lit]")].map((lamp) => lamp.getAttribute("data-lit")).indexOf("true");
  expect(page.body.querySelectorAll('[aria-label="Next scene"]')).toHaveLength(1);
  expect(lit()).toBe(0);
  await page.press("Next scene");
  expect(lit()).toBe(1);
  await page.press("Scene before");
  await page.press("Scene before");
  expect(lit()).toBe(4);
});

test.each([[false, BUDDIES.at(-1)!.name], [true, "sprite"]])("with leads=%s the size slider starts on the %s", async (leads, name) => {
  const { body } = await open({ creatures, arranged: { buddies: BUDDIES, leads } });
  expect(body.querySelector(`[aria-label="Scale ${name}"]`)).not.toBeNull();
});

test("a buddy whose picture doesn't load is left out, and the rest can be edited and saved", async () => {
  const page = await open({ creatures, arranged: { buddies: [{ id: "0", name: "tiny noodle" }, BUDDIES[0]] } });
  await page.press("Next scene");
  const start = await page.png();
  expect(area(start, colorOf("1")).right).toBeGreaterThan(0);
  await page.key("ArrowUp");
  expect(area(await page.png(), colorOf("1")).top).toBeLessThan(area(start, colorOf("1")).top);
});

test("without the setting for a collection, the editor has no buddies", async () => {
  expect((await open()).body.textContent).not.toContain("Pokémon");
  expect((await open({ photo: "blob:the-photo", creatures })).body.textContent).toContain("+ Add a Pokémon");
});

test.each([["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 1], ["any other device", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0]])("on %s, saving the PNG opens the share sheet as often as it should", async (_, userAgent, times) => {
  const share = vi.fn(async () => {});
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints: 0, canShare: () => true, share });
  const page = await open();
  await page.png();
  await act(async () => page.link("png").click());
  expect(share).toHaveBeenCalledTimes(times);
  if (times) expect(share).toHaveBeenCalledWith({ files: [expect.objectContaining({ name: "spritebooth.png", type: "image/png" })] });
});
