// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Picture } from "../../machine/picture";
import { SpinScreen } from "./spin-screen";

// They paint on a canvas, which the fake DOM doesn't have.
vi.mock("../../lineup/edge", () => ({ Edge: () => createElement("img") }));
vi.mock("../../machine/slot", () => ({ Slot: ({ spending }: { spending: boolean }) => createElement("i", { "data-spending": spending }) }));
// It draws on a canvas too, and entrance.test.ts is about it.
const entrance = vi.hoisted(() => vi.fn());
vi.mock("../../machine/entrance", async (load) => ({ ...(await load<object>()), Entrance: (props: object) => (entrance(props), null) }));
vi.mock(import("../../machine/output"), () => ({
  Output: ({ photo, sprite, drawnRef, onNew, creatures, arranged, marks }) => {
    if (drawnRef) drawnRef.current = drawn;
    return createElement("div", { "data-machine": true, "data-finished": true, "data-new": !!onNew, "data-marks": marks, "data-times": arranged?.moved?.[0]?.times, "data-buddies": creatures && arranged?.buddies.map(({ id }) => id).join() }, `${photo} ${sprite}`, createElement("input", { key: "outline", type: "range", "aria-label": "Outline", min: 0, max: 3, defaultValue: 1, onChange: (event) => pressed(`Outline ${event.target.value}`) }), createElement("button", { key: "shadow", "aria-label": "Shadow", onClick: () => pressed("Shadow") }), createElement("a", { key: "save", download: "spritebooth.png", onClick: () => pressed("save") }), createElement("input", { key: "size", type: "range", "aria-label": "Scale sprite", min: 3, max: 20, step: "any", defaultValue: 5, onChange: (event) => pressed(`size ${event.target.value}`) }), createElement("canvas", { key: "picture", ref: (canvas: HTMLElement | null) => void (canvas && Object.assign(canvas, { getBoundingClientRect: () => new DOMRect(100, 200, 400, 500) })), onPointerDown: at("down"), onPointerMove: at("move"), onPointerUp: at("up") }), createElement("div", { key: "screen", "data-screen": true }));
  },
}));
const pressed = vi.fn();
const pointer: [string, number, number][] = [];
const at = (what: string) => (event: { clientX: number; clientY: number; buttons: number }) => {
  if (event.buttons === (what === "up" ? 0 : 1)) pointer.push([what, Math.round(event.clientX), Math.round(event.clientY)]); // the editor takes a move without a button for a release
};
const SOLID = { width: 10, height: 10, data: new Uint8ClampedArray(400).fill(255) };
const drawn: Picture = { size: { width: 100, height: 100 }, behind: undefined, stickers: [{ whole: SOLID, pieces: { figure: SOLID, edge: SOLID, shade: SOLID }, place: { x: 0.75, y: 0.7, times: 5 } }] };
vi.mock("./soft", () => ({ soften: () => {} }));

const pair = (name: string) => ({ photo: `/${name}.jpg`, sprite: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAABQ" });
const landings = ["one", "two", "three", "mine"].map(pair);
/** Milliseconds from the start, with the values the page starts with. */
const PRESS = 3900 + 1100;
const SPIN = PRESS + 720;
const STOPS = [1350, 1650, 1950, 2950].map((stop) => SPIN + stop);

let root: Root;
let body: HTMLElement;
beforeEach(() => {
  pressed.mockClear();
  pointer.length = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  Object.assign(HTMLImageElement.prototype, { decode: async () => {} });
  body = document.body.appendChild(document.createElement("div"));
  root = createRoot(body);
});
afterEach(async () => {
  await act(async () => root.unmount());
  body.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wait = (time: number) => act(() => vi.advanceTimersByTimeAsync(time));
async function open(more: Partial<Parameters<typeof SpinScreen>[0]> = {}) {
  await act(async () => root.render(createElement(SpinScreen, { landings, passing: [], problems: [], query: { bare: "" }, ...more })));
}
const reels = () => [...body.querySelectorAll("[data-screen] > div")];
/** What faces the viewer in each slot, or nothing while a reel turns. */
const front = () => reels().map((reel) => ([...reel.children] as HTMLElement[]).find((tile) => tile.style.transform === "")).map((tile) => tile?.querySelector("img")?.getAttribute("src"));
const START = ["couple", "crouch", "coat"].map((name) => `/examples/${name}/photo.jpg`);

test("yours is on the far right, and after the coin the reels stop from left to right, yours on the visitor's photo with its sprite", async () => {
  await open();
  expect(reels().map((reel) => reel.firstElementChild!.textContent)).toEqual(["", "", "", "+Add your photo"]);
  await wait(PRESS - 100);
  expect(front()).toEqual([...START, "/mine.jpg"]);
  expect(body.querySelector("[data-spending]")!.getAttribute("data-spending")).toBe("false");
  await wait(200);
  expect(body.querySelector("[data-spending]")!.getAttribute("data-spending")).toBe("true");
  await wait(SPIN + 700 - PRESS - 100);
  expect(front()).toEqual([undefined, undefined, undefined, undefined]);

  const order: string[] = [];
  for (let now = SPIN + 700; now < STOPS[3] + 600; now += 50) {
    front().forEach((photo, i) => photo === landings[i].photo && !order.includes(photo) && order.push(photo));
    await wait(50);
  }
  expect(order).toEqual(landings.map(({ photo }) => photo));
  expect(front()).toEqual(landings.map(({ photo }) => photo));
  expect(body.querySelector('[data-wins="true"]')!.querySelector("[data-sticker] img:last-child")!.getAttribute("src")).toBe(landings[3].sprite);
});

test("the photo takes the visitor's place before the coin, and a resize starts the round over", async () => {
  await open();
  const place = () => reels()[3].firstElementChild!;
  const key = () => body.querySelector("button")!.textContent;
  expect(place().textContent).toBe("+Add your photo");
  await wait(PRESS - 100);
  expect(place().textContent).not.toContain("Add your photo");
  expect(key()).toBe("Make my spriteCosts 1 coin");
  await wait(STOPS[3] + 600);
  const spent = body.querySelector("[data-spending]");
  await act(async () => void dispatchEvent(new Event("resize")));
  await wait(100);
  expect(place().textContent).toBe("+Add your photo");
  expect(key()).toBe("Choose a photo");
  // Another slot, because the old one would let its coin roll back out.
  expect(body.querySelector("[data-spending]")).not.toBe(spent);
  expect(body.querySelector("[data-spending]")!.getAttribute("data-spending")).toBe("false");
});

test("a slot without its pair lands on a marked placeholder", async () => {
  await open({ landings: [landings[0], null, landings[2], landings[3]] });
  await wait(STOPS[3] + 600);
  expect(reels().map((reel) => reel.children[1].textContent)).toEqual(["", "Placeholder 2", "", ""]);
});

test("a changed control keeps the set in the address", async () => {
  await open({ query: { set: "2" } });
  await act(async () => [...body.querySelectorAll("button")].find((button) => button.textContent === "Hard stop")!.click());
  expect(location.search).toBe("?state=spin&set=2&settle=clunk");
});

test("the R key plays it from the start", async () => {
  await open();
  await wait(STOPS[3] + 600);
  await act(async () => void dispatchEvent(new KeyboardEvent("keydown", { key: "r" })));
  await wait(100);
  expect(reels()[3].firstElementChild!.textContent).toBe("+Add your photo");
  expect(front().slice(0, 3)).toEqual(START);
  await wait(STOPS[3] + 600);
  expect(front()).toEqual(landings.map(({ photo }) => photo));
});

test("with reduced motion nothing spins: the pairs are just there after the coin", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener: () => {}, removeEventListener: () => {} }));
  await open();
  for (let now = 0; now < SPIN + 200; now += 50) {
    expect(front()).not.toContain(undefined);
    await wait(50);
  }
  expect(front()).toEqual(landings.map(({ photo }) => photo));
});

test("with take the winner moves on to the finished screen, whose keys work from the keyboard, and R starts the take over", async () => {
  await open({ query: { bare: "", take: "", set: "2" } });
  await wait(STOPS[3] + 430 + 1400 + 130); // the others are on their way out
  expect(body.querySelector("[data-finished]")).toBeNull();
  expect(reels().map((reel) => !!reel.querySelector('[data-wins="true"]'))).toEqual([false, false, false, true]);
  await wait(400);
  expect(body.querySelector("[data-finished]")!.textContent).toBe(`${landings[3].photo} ${landings[3].sprite}`);
  expect(body.querySelector("main")!.getAttribute("data-small")).toBe("false"); // the frame has room for the full name in any window
  expect(body.querySelector("[data-finished]")!.hasAttribute("data-times")).toBe(false); // only the demo lands it small
  expect(entrance.mock.lastCall![0]).toMatchObject({ stage: "arrive", sprite: landings[3].sprite, from: { photo: expect.any(HTMLImageElement) } });
  const press = (key: string) => act(async () => void dispatchEvent(new KeyboardEvent("keydown", { key })));
  for (const key of ["3", "0", "s", "p", "x"]) await press(key);
  expect(pressed.mock.calls.flat()).toEqual(["Outline 3", "Outline 0", "Shadow", "save"]);
  await wait(6000); // only the demo edits by itself
  expect(pressed).toHaveBeenCalledTimes(4);
  await press("r");
  await wait(100);
  expect(body.querySelector("[data-finished]")).toBeNull();
  expect(reels()[3].firstElementChild!.textContent).toBe("+Add your photo");
});

test("with demo the sprite is scaled, dragged into place and saved by itself, and window.__take says when and where", async () => {
  await open({ query: { bare: "", take: "", demo: "" } });
  const moves = STOPS[3] + 430 + 1400 + 260;
  const pass = async (time: number) => {
    for (let now = 0; now < time; now += 20) await wait(20); // the page changes only between two waits
  };
  await wait(moves - 100);
  await pass(100 + 1475 + 800 - 60);
  expect(pressed).not.toHaveBeenCalled();
  const marks = () => body.querySelector("[data-finished]")!.getAttribute("data-marks");
  expect(marks()).toBe("false");
  await pass(300);
  expect(marks()).toBe("true"); // while it is scaled
  await pass(1500);
  expect(marks()).toBe("true"); // and dragged
  await pass(2200);
  expect(marks()).toBe("false"); // and saved
  expect(body.querySelector("[data-finished]")!.getAttribute("data-new")).toBe("false");
  expect(body.querySelector("[data-finished]")!.getAttribute("data-times")).toBe("4");
  expect(pressed.mock.calls.flat().filter((one) => !one.startsWith("size"))).toEqual(["save"]);
  expect(Number(pressed.mock.calls.flat().filter((one) => one.startsWith("size")).at(-1).slice(5))).toBeCloseTo(8);
  expect([pointer[0], pointer.at(-1)]).toEqual([["down", 400, 550], ["up", 348, 530]]); // to 62% and 66% of the photo
  expect(pointer.some(([what]) => what === "move")).toBe(true);
  expect(window.__take![0]).toMatchObject({ what: "photo", x: 100, y: 200, width: 400, height: 500 });
  const edits = window.__take!.slice(1);
  expect(edits.map(({ what }) => what)).toEqual(["sprite size, from", "sprite size, to", "sprite, from", "sprite, to", "save"]);
  expect(edits.slice(2, 4)).toMatchObject([{ x: 400, y: 550 }, { x: 348, y: 530 }]);
  const first = edits[0].t;
  expect(Math.abs(first - (moves + 1475 + 800))).toBeLessThan(60);
  edits.map(({ t }) => t - first).forEach((t, i) => expect(Math.abs(t - [0, 700, 1400, 2100, 2800][i])).toBeLessThan(30));
  await act(async () => void dispatchEvent(new KeyboardEvent("keydown", { key: "r" })));
  await wait(6000);
  expect(pressed.mock.calls.flat().filter((one) => one === "save")).toHaveLength(1);
});

test.each([
  { creature: "mossy-pebble", buddies: "7" },
  { creature: "nobody", buddies: null },
])("with creature=$creature the finished screen of the take gets the buddy of that name", async ({ creature, buddies }) => {
  const list = `data:application/json,${JSON.stringify({ results: [{ name: "tiny-acorn", url: "/3/" }, { name: "mossy-pebble", url: "/7/" }] })}`;
  await open({ query: { bare: "", take: "", creature }, creatures: { list, pictures: "data:,{id}" } });
  await wait(STOPS[3] + 430 + 1400 + 530);
  expect(body.querySelector("[data-finished]")!.getAttribute("data-buddies")).toBe(buddies);
});

test("without take the spin ends on the winner", async () => {
  await open();
  await wait(STOPS[3] + 6000);
  expect(body.querySelector("[data-finished]")).toBeNull();
  expect(front()).toEqual(landings.map(({ photo }) => photo));
});
