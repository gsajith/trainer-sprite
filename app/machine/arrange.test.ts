// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { decode } from "@/lib/png";
import { type PictureShape, spriteBox } from "@/lib/scene";
import type { Pixels } from "@/lib/sticker";
import { Output } from "./output";
import { body, drawPicture, type Picture } from "./picture";

/** How wide and high the sprite, every creature and the photo are. */
const sizes = vi.hoisted(() => ({ sprite: [40, 40], creature: [40, 40], photo: [1600, 900] }));
/** What each of them waits for before it is loaded, when a test sets it. */
const waits = vi.hoisted(() => ({}) as Partial<Record<"sprite" | "creature" | "photo", Promise<void>>>);

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock(import("./picture"), async (load) => {
  // Everything that loads is a picture whose columns differ, so that a move shows.
  const pixels = ([width, height]: number[]): Pixels => ({ width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(i / 4) % width)) });
  return { ...(await load()), drawPicture: vi.fn(), pngPicture: async () => new Uint8Array(), readPixels: async () => (await waits.sprite, pixels(sizes.sprite)), readCreature: async () => (await waits.creature, pixels(sizes.creature)), readPhoto: async () => (await waits.photo, Object.assign(document.createElement("canvas"), { width: sizes.photo[0], height: sizes.photo[1] })) };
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
  Object.assign(sizes, { sprite: [40, 40], creature: [40, 40], photo: [1600, 900] });
  Object.assign(waits, { sprite: undefined, creature: undefined, photo: undefined });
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
async function open(scene: number, moved?: Record<number, { x: number; y: number; times: number }>, names = ["mossy pebble"], to?: PictureShape) {
  const place = document.body.appendChild(document.createElement("div"));
  const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
  await act(async () => createRoot(place).render(createElement(Output, { sprite: "sprite.png", photo: "photo.jpg", run: "run", creatures: { list: "list", pictures: "{id}.png" }, arranged: { buddies: names.map((name, i) => ({ id: String(i + 1), name })), moved, to } })));
  await settle();
  for (let i = 0; i < scene; i++) await act(async () => place.querySelector<HTMLElement>("[aria-label='Next scene']")!.click());
  await settle();
  return place;
}

/** Sets the size slider, which is that of the one in front. */
const slide = (place: HTMLElement, value: number) =>
  act(async () => {
    const slider = place.querySelector<HTMLInputElement>("[aria-label^=Scale]")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, String(value));
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });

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

test("a mouse that passes by between two steps of a scroll doesn't end the scroll", async () => {
  const zoomed = async (passes: boolean) => {
    const canvas = (await open(0, places)).querySelector("canvas[role=img]")!;
    for (let i = 0; i < 6; i++) {
      const wheel = Object.assign(new Event("wheel", { cancelable: true }), { deltaY: -20, deltaMode: 0, DOM_DELTA_LINE: 1, clientX: 135, clientY: 60 });
      Object.defineProperty(wheel, "timeStamp", { value: i * 100 });
      await act(async () => void canvas.dispatchEvent(wheel));
      if (passes) await act(async () => void canvas.dispatchEvent(Object.assign(new Event("pointermove", { bubbles: true }), { pointerId: 1, clientX: 136, clientY: 60, buttons: 0 })));
    }
    return drawn();
  };
  const still = await zoomed(false);
  document.body.innerHTML = "";
  expect(await zoomed(true)).toBe(still);
});

test("the sprite starts anew in every shape until it is moved, and a creature keeps pixels as large as the sprite's", async () => {
  const place = await open(0);
  const press = (name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  const key = (key: string) => act(async () => void place.querySelector("canvas[role=img]")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  /** The sprite's place and the creature's size. The last one touched is in front. */
  const now = (sprite = 0) => {
    const { stickers } = vi.mocked(drawPicture).mock.lastCall![1] as Picture;
    return { sprite: stickers[sprite].place, creature: stickers[1 - sprite].place.times };
  };
  const shapes = ["Square picture", "Wide picture", "Tall picture"];
  const starts = [];
  for (const shape of shapes) {
    await press(shape);
    starts.push(now().sprite);
    expect(now().creature).toBe(now().sprite.times);
  }
  expect(new Set(starts.map(({ times }) => times)).size).toBeGreaterThan(1);

  await key("ArrowUp"); // the creature, which is in front
  for (const [i, shape] of shapes.entries()) {
    await press(shape);
    expect(now()).toEqual({ sprite: starts[i], creature: starts[i].times });
  }

  await key("Enter");
  await key("ArrowUp"); // the sprite
  const { times } = now(1).sprite;
  for (const shape of shapes) {
    await press(shape);
    expect([now(1).sprite.times, now(1).creature]).toEqual([times, times]);
  }
});

test("in another shape a creature that wasn't moved gives way to one that was, and a press on the same shape moves nobody", async () => {
  Object.assign(sizes, { sprite: [40, 72], creature: [28, 48] });
  const place = await open(0, undefined, ["mossy pebble", "sunny acorn"]);
  const press = (name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  const stickers = () => (vi.mocked(drawPicture).mock.lastCall![1] as Picture).stickers.map(({ place }) => place);
  await press("Wide picture"); // the only one with room for three of them
  const [, first, second] = stickers();
  expect(first.x).not.toBeCloseTo(second.x, 1);
  for (let i = 0; i < Math.round(Math.abs(second.x - first.x) * 50); i++) await act(async () => void place.querySelector("canvas[role=img]")!.dispatchEvent(new KeyboardEvent("keydown", { key: second.x > first.x ? "ArrowLeft" : "ArrowRight", bubbles: true })));
  const over = stickers();
  expect(over[1]).toEqual(first);
  expect(over[2].x).toBeCloseTo(first.x, 1);
  await press("Wide picture");
  expect(stickers()).toEqual(over);
  await press("Tall picture");
  await press("Wide picture");
  const [, untouched, moved] = stickers();
  expect(moved.x).toBe(over[2].x);
  expect(Math.abs(untouched.x - moved.x)).toBeGreaterThan(0.2);
});

test.each(["sprite", "creature", "photo"] as const)("a state of /screens with a shape to change to looks as after the press on that shape, also when the %s loads last", async (last) => {
  Object.assign(sizes, { sprite: [40, 72], creature: [56, 48] });
  const names = ["mossy pebble", "sunny acorn"];
  const moved = { 1: { x: 0.2, y: 0.8, times: 12 } }; // its size follows the sprite's, and how low it may stay depends on its height
  const press = (place: HTMLElement, name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  await press(await open(0, moved, names), "Picture in the photo's shape");
  const pressed = drawn();

  let load = () => {};
  waits[last] = new Promise((done) => (load = done));
  const place = await open(0, moved, names, "photo");
  await act(async () => load());
  await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
  expect(drawn()).toBe(pressed);
  await press(place, "Tall picture"); // and it changes only once
  expect(place.querySelector("[aria-label='Tall picture']")!.getAttribute("aria-pressed")).toBe("true");
});

const SHAPES = ["Tall picture", "Square picture", "Wide picture"];
const GROUND = 0.94; // of the picture's height
/** Who is touched, by its place in the order they were added, where 0 is the sprite, and how many buddies there are. */
const WHO = [
  { who: "the sprite", touched: 0, buddies: 2 },
  { who: "a buddy", touched: 1, buddies: 1 },
  { who: "one of two buddies", touched: 1, buddies: 2 },
];
type Row = { who: string; touched?: number; buddies: number; how: string; to?: number; up?: number; group?: boolean };
/** With `to` they are scaled to that size, and they are moved up by so many presses of the key. */
const ROWS: Row[] = [
  { who: "nobody", buddies: 2, how: "touched" },
  ...[{ how: "moved", up: 1 }, { how: "scaled to a middle size", to: 14 }, { how: "scaled until it just fits the wide picture and moved up", to: 12, up: 6 }, { how: "scaled to the largest size", to: 32 }, { how: "scaled beside a large group", to: 6, group: true }].flatMap((how) => WHO.map((who) => ({ ...who, ...how }))),
];
/** Only a narrow photo has a shape where a large group is too large at the first step of the sizes. */
const shapesOf = ({ group }: Row) => (group ? [...SHAPES, "Picture in the photo's shape"] : SHAPES);

test.each(ROWS.flatMap((row) => shapesOf(row).map((shape) => ({ shape, ...row }))))("everybody stands as they should with $who $how in the $shape, there and in every other shape", async ({ shape, ...row }) => {
  const { touched, buddies, to, up = 0, group } = row;
  Object.assign(sizes, { sprite: [40, 72], creature: [28, 48] }, group && { sprite: [256, 128], photo: [900, 1600] }); // only the wide picture has room for three of them
  const place = await open(0, undefined, ["mossy pebble", "sunny acorn"].slice(0, buddies));
  const press = (name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  const key = (key: string) => act(async () => void place.querySelector("canvas[role=img]")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  const order = Array.from({ length: buddies + 1 }, (_, i) => i); // from the back to the front
  const now = () => {
    const { size, stickers } = vi.mocked(drawPicture).mock.lastCall![1] as Picture;
    const all = stickers.map((one, i) => {
      const box = spriteBox(one.place, body(one), size);
      return { who: order[i], place: one.place, times: one.place.times, ...box, top: box.y / size.height, feet: (box.y + box.height) / size.height };
    });
    return { size, all: all.sort((a, b) => a.who - b.who) };
  };

  await press(shape);
  if (touched !== undefined) {
    while (order.at(-1) !== touched) {
      await key("Enter");
      order.push(order.shift()!);
    }
    if (to) await slide(place, to);
    for (let i = 0; i < up; i++) await key("ArrowUp");
    if (to) expect(now().all[touched].times).toBe(to);
  }

  const start = now().all;
  const faults = (placed = true) => {
    const { size, all } = now();
    const alike = all.filter(({ who }) => !to || who !== touched);
    const found = new Set(alike.map(({ times }) => times)).size > 1 ? ["the pixels differ in size"] : [];
    for (const { who, times, x, width, height, top, feet } of all) {
      const before = start[who];
      // A figure that is scaled keeps its middle, so its feet can be lower already, and one higher than the picture has its head in it instead.
      if (feet > Math.max(1, before.feet, height / size.height) + 1e-9 || feet < 0) found.push(`the feet of ${who} are outside`);
      if (before.top >= 0 && top < -1e-9 && height <= size.height) found.push(`the head of ${who} is outside`);
      if (who !== 0 && touched === 0 && times !== before.times) found.push(`${who} has another size`);
      if (who === touched) continue;
      if (Math.abs(feet - GROUND) > 1e-6) found.push(`${who} is off the ground`);
      if (who === 0 || !placed) continue;
      // It came after the sprite, after those that were touched and after the buddies added before it, so it is the one to give way.
      const others = all.filter((one) => one.who === touched || one.who < who);
      const free = (left: number, right: number) => others.every((one) => right <= one.x || left >= one.x + one.width);
      const wide = width + 6 * times; // with the widest outline
      const room = Array.from({ length: 200 }, (_, i) => (i / 199) * (size.width - wide)).some((left) => free(left, left + wide));
      if (room && !free(x, x + width)) found.push(`${who} stands on another, and there is room`);
    }
    return found;
  };
  /** Who doesn't stand as before, where one for whom only the height counts may stand further to the side. */
  const astray = (before: typeof start, aside: (who: number) => boolean) =>
    now().all.filter(({ who, place }) => (["x", "y", "times"] as const).some((part) => !(part === "x" && aside(who)) && Math.abs(place[part] - before[who].place[part]) > 1e-9)).map(({ who }) => `${who} isn't back`);
  const found = faults(!to).map((fault) => `${shape}: ${fault}`); // somebody who is scaled moves nobody else, until the shape changes
  const others = shapesOf(row).filter((one) => one !== shape);
  for (const next of [...others, shape]) {
    await press(next);
    found.push(...faults().map((fault) => `${next}: ${fault}`));
  }
  found.push(...astray(start, (who) => !!to && who !== 0 && who !== touched)); // the other buddies have given way to the new size
  const back = now().all;
  for (const next of [others[0], shape]) await press(next);
  found.push(...astray(back, () => false).map((fault) => `the second time ${fault}`));
  expect(found).toEqual([]);
});

test("in its own shape a moved sprite is where it was put, also over the lower edge, however often the shape changes", async () => {
  Object.assign(sizes, { sprite: [40, 72] });
  const place = await open(0, undefined, []);
  const press = (name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  const key = (key: string) => act(async () => void place.querySelector("canvas[role=img]")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  const now = () => (vi.mocked(drawPicture).mock.lastCall![1] as Picture).stickers[0].place;
  const start = now();
  for (const [way, presses] of [["ArrowUp", 1], ["ArrowDown", 12]] as const) {
    for (let i = 0; i < presses; i++) await key(way);
    const put = now();
    expect(put.y).not.toBeCloseTo(start.y, 2);
    for (const shape of ["Wide picture", "Square picture", "Wide picture", "Tall picture"]) await press(shape);
    expect(now().x).toBe(put.x);
    expect(now().y).toBeCloseTo(put.y, 9);
  }
});

test("in another shape a creature that wasn't moved keeps its size when the sprite was scaled", async () => {
  const place = await open(0);
  const press = (name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  const times = () => (vi.mocked(drawPicture).mock.lastCall![1] as Picture).stickers.map(({ place }) => place.times);
  const [creature] = times();
  await act(async () => void place.querySelector("canvas[role=img]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await slide(place, 6);
  expect(times()).toEqual([creature, 6]);
  expect(creature).not.toBe(6);
  for (const shape of ["Wide picture", "Square picture", "Tall picture"]) {
    await press(shape);
    expect(times()).toEqual([creature, 6]);
  }
});

test("a creature as large as a moved group sprite stays so where the shape allows only larger ones", async () => {
  Object.assign(sizes, { sprite: [256, 128], photo: [900, 1600] });
  const place = await open(0);
  const press = (name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  const times = () => (vi.mocked(drawPicture).mock.lastCall![1] as Picture).stickers.map(({ place }) => place.times);
  await press("Picture in the photo's shape");
  for (const name of ["Enter", "ArrowUp"]) await act(async () => void place.querySelector("canvas[role=img]")!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })));
  const small = times()[0];
  expect(times()).toEqual([small, small]);
  await press("Tall picture");
  expect(times()[0]).toBeGreaterThan(small);
  expect(times()[0]).toBe(times()[1]);
});

test("a creature at the largest size gets smaller at once in a larger shape", async () => {
  const place = await open(0);
  const press = (name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  const size = () => (vi.mocked(drawPicture).mock.lastCall![1] as Picture).stickers[1].place.times;
  const largest = async () => (await press("Wide picture"), await slide(place, 32), await press("Tall picture"));
  await largest();
  expect(size()).toBe(32);
  const pinch = Object.assign(new Event("wheel", { cancelable: true }), { deltaY: 20, deltaMode: 0, DOM_DELTA_LINE: 1, ctrlKey: true, clientX: 135, clientY: 270 });
  const { x, y } = (vi.mocked(drawPicture).mock.lastCall![1] as Picture).stickers[1].place;
  await act(async () => void place.querySelector("canvas[role=img]")!.dispatchEvent(Object.assign(pinch, { clientX: x * 270, clientY: y * 337.5 })));
  expect(size()).toBe(26);
  await largest();
  await slide(place, 10);
  expect(size()).toBe(10);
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

/** What the page has selected: the name on the size slider. */
const chosen = (place: HTMLElement) => place.querySelector("input[aria-label^=Scale]")!.getAttribute("aria-label");
const label = (place: HTMLElement) => place.querySelector("canvas[role=img]")!.getAttribute("aria-label");
const tap = async (on: Element, x = 0, y = 0) => {
  for (const [type, buttons] of [["pointerdown", 1], ["pointerup", 0]] as const) await act(async () => void on.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerId: 1, clientX: x, clientY: y, buttons })));
};

test("a tap selects what it is on, a second one on the photo or the meadow or one beside everything ends that", async () => {
  for (const [scene, name] of [[0, "photo"], [1, "meadow"], [2, "meadow"]] as const) {
    const place = await open(scene, places);
    const canvas = place.querySelector("canvas[role=img]")!;
    const marked = () => vi.mocked(drawPicture).mock.lastCall![3];
    expect(chosen(place)).toBe("Scale mossy pebble");
    await tap(canvas, 54, 270);
    expect(chosen(place)).toBe("Scale sprite");
    await tap(canvas, 135, 60);
    expect([chosen(place), marked()]).toEqual([`Scale ${name}`, "behind"]);
    await tap(canvas, 135, 60);
    expect([chosen(place), marked()]).toEqual(["Scale sprite", undefined]);
    await tap(canvas, 135, 60);
    await tap(place.querySelector("[aria-label='Shadow']")!); // a key keeps it
    expect(chosen(place)).toBe(`Scale ${name}`);
    await tap(document.body);
    expect([chosen(place), marked()]).toEqual(["Scale sprite", undefined]);
    await tap(canvas, 216, 270);
    expect(chosen(place)).toBe("Scale mossy pebble");
    expect(marked()).toBe((vi.mocked(drawPicture).mock.lastCall![1] as Picture).stickers.at(-1)); // the last one touched is in front
    document.body.innerHTML = "";
  }
});

test("the keys move, scale and flip only what is selected, by hand or from the keyboard, and Reset puts all of it back", async () => {
  const place = await open(1, places);
  const canvas = place.querySelector("canvas[role=img]")!;
  const press = (name: string) => act(async () => place.querySelector<HTMLElement>(`[aria-label="${name}"]`)!.click());
  const key = (key: string, shiftKey = false) => act(async () => void canvas.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true })));
  const scene = () => {
    const { behind, stickers } = vi.mocked(drawPicture).mock.lastCall![1] as Picture;
    const [first, second] = [...stickers].sort((a, b) => a.place.x - b.place.x);
    return { behind, first, second };
  };
  const start = scene();
  await key("ArrowUp"); // the creature is in front
  await press("Flip mossy pebble");
  const one = scene();
  expect(one.second.place.y).toBeLessThan(start.second.place.y);
  expect(one.second.whole).not.toBe(start.second.whole);
  expect([one.first, one.behind]).toEqual([start.first, start.behind]);

  await key("Enter"); // the other one comes to the front
  expect(chosen(place)).toBe("Scale sprite");
  await key("ArrowRight", true); // the meadow, which stays unselected
  expect(chosen(place)).toBe("Scale sprite");
  const two = scene();
  expect([two.first.place, two.second.place]).toEqual([one.first.place, one.second.place]);
  expect(two.behind).not.toEqual(one.behind);

  await key("Enter", true);
  expect(chosen(place)).toBe("Scale meadow");
  await press("Flip meadow");
  await key("+");
  const three = scene();
  expect([three.first.place, three.second.place]).toEqual([one.first.place, one.second.place]);
  await press("Reset the picture");
  expect(scene().behind).not.toEqual(start.behind); // the photo again, which is the first scene
  await press("Next scene");
  expect(scene().behind).toEqual(start.behind);
  expect(new Set([scene().first.whole, scene().second.whole])).toEqual(new Set([start.first.whole, start.second.whole]));
});

test("the Tab key goes to what is behind, the sprite and each creature, and selects it where it is", async () => {
  const place = await open(1, places);
  const stops = [...place.querySelectorAll<HTMLElement>("button[aria-label^='Select ']")];
  const seen = () => {
    const [, picture, , marked] = vi.mocked(drawPicture).mock.lastCall! as [unknown, Picture, unknown, { key?: number } | "behind" | undefined];
    return { order: picture.stickers.map(({ key }) => key), marked: marked === "behind" ? marked : marked?.key, picture };
  };
  const { order } = seen();
  const names = [];
  for (const stop of stops) {
    await act(async () => stop.focus());
    names.push([chosen(place), seen().marked]);
    expect(seen().order).toEqual(order);
  }
  expect(names).toEqual([["Scale meadow", "behind"], ["Scale sprite", 0], ["Scale mossy pebble", 1]]);

  await act(async () => stops[1].focus());
  const at = (key: number) => seen().picture.stickers.find((one) => one.key === key)!.place;
  const before = [at(0), at(1)];
  for (const key of ["ArrowUp", "+", "+"]) await act(async () => void stops[1].dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
  expect(at(0).y).toBeLessThan(before[0].y);
  expect(at(0).times).toBeGreaterThan(before[0].times);
  expect(at(1)).toEqual(before[1]);
  await act(async () => stops[1].click());
  expect(seen().order.at(-1)).toBe(0);
});

test("the picture says who is on it", async () => {
  expect(label(await open(0))).toBe("Trainer sprite and 1 Pokémon");
});
