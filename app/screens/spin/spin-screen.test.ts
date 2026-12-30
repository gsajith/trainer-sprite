// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SpinScreen } from "./spin-screen";

// They paint on a canvas, which the fake DOM doesn't have.
vi.mock("../../lineup/edge", () => ({ Edge: () => createElement("i") }));
vi.mock("../../machine/slot", () => ({ Slot: ({ spending }: { spending: boolean }) => createElement("i", { "data-spending": spending }) }));
// It draws on a canvas too, and entrance.test.ts is about it.
const entrance = vi.hoisted(() => vi.fn());
vi.mock("../../machine/entrance", async (load) => ({ ...(await load<object>()), Entrance: (props: object) => (entrance(props), null) }));
vi.mock(import("../../machine/output"), () => ({
  Output: ({ photo, sprite }) =>
    createElement("div", { "data-machine": true, "data-finished": true }, `${photo} ${sprite}`, ...["Outline 0", "Outline 1", "Outline 2", "Outline 3", "Shadow"].map((name) => createElement("button", { key: name, "aria-label": name, onClick: () => pressed(name) })), createElement("a", { key: "save", download: "spritebooth.png", onClick: () => pressed("save") }), createElement("input", { key: "size", type: "range", "aria-label": "Size of the sprite", min: 3, max: 20, step: 0.1, defaultValue: 5, onChange: (event) => pressed(`size ${event.target.value}`) }), createElement("div", { key: "screen", "data-screen": true })),
}));
const pressed = vi.fn();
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
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  Object.assign(HTMLElement.prototype, { animate: () => ({}) });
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
const START = ["coat", "crouch", "bob"].map((name) => `/examples/${name}/photo.jpg`);

test("yours is on the far right, and after the coin the reels stop from left to right, yours on the visitor's photo with its sprite", async () => {
  await open();
  expect(reels().map((reel) => reel.firstElementChild!.textContent)).toEqual(["", "", "", "+Yours"]);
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
  expect(body.querySelector('[data-wins="true"]')!.querySelector("[data-sticker] img")!.getAttribute("src")).toBe(landings[3].sprite);
});

test("the photo takes the visitor's place before the coin, and a resize starts the round over", async () => {
  await open();
  const place = () => reels()[3].firstElementChild!;
  const key = () => body.querySelector("button")!.textContent;
  expect(place().textContent).toBe("+Yours");
  await wait(PRESS - 100);
  expect(place().textContent).not.toContain("Yours");
  expect(key()).toBe("Make my spriteCosts 1 coin");
  await wait(STOPS[3] + 600);
  const spent = body.querySelector("[data-spending]");
  await act(async () => void dispatchEvent(new Event("resize")));
  await wait(100);
  expect(place().textContent).toBe("+Yours");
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
  expect(reels()[3].firstElementChild!.textContent).toBe("+Yours");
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
  expect(entrance.mock.lastCall![0]).toMatchObject({ stage: "arrive", sprite: landings[3].sprite, from: { photo: expect.any(HTMLImageElement) } });
  const press = (key: string) => act(async () => void dispatchEvent(new KeyboardEvent("keydown", { key })));
  for (const key of ["3", "0", "s", "p", "x"]) await press(key);
  expect(pressed.mock.calls.flat()).toEqual(["Outline 3", "Outline 0", "Shadow", "save"]);
  await press("r");
  await wait(100);
  expect(body.querySelector("[data-finished]")).toBeNull();
  expect(reels()[3].firstElementChild!.textContent).toBe("+Yours");
});

test("with demo the edits come by themselves, in their order, and window.__take says when and where", async () => {
  await open({ query: { bare: "", take: "", demo: "" } });
  const moves = STOPS[3] + 430 + 1400 + 260;
  const pass = async (time: number) => {
    for (let now = 0; now < time; now += 20) await wait(20); // the page changes only between two waits
  };
  await wait(moves - 100);
  await pass(100 + 1535 + 800 - 60);
  expect(pressed).not.toHaveBeenCalled();
  await pass(4000);
  expect(pressed.mock.calls.flat().filter((one) => !one.startsWith("size"))).toEqual(["Outline 3", "Shadow", "Shadow", "save"]);
  expect(pressed.mock.calls.flat().filter((one) => one.startsWith("size")).at(-1)).toBe("size 6");
  expect(window.__take!.map(({ what }) => what)).toEqual(["outline 3", "shadow off", "shadow on", "sprite size, from", "sprite size, to", "save"]);
  const first = window.__take![0].t;
  expect(Math.abs(first - (moves + 1535 + 800))).toBeLessThan(60);
  window.__take!.map(({ t }) => t - first).forEach((t, i) => expect(Math.abs(t - [0, 700, 1400, 2100, 2700, 3400][i])).toBeLessThan(30));
  await act(async () => void dispatchEvent(new KeyboardEvent("keydown", { key: "r" })));
  await wait(6000);
  expect(pressed.mock.calls.flat().filter((one) => one === "save")).toHaveLength(1);
});

test("without take the spin ends on the winner", async () => {
  await open();
  await wait(STOPS[3] + 6000);
  expect(body.querySelector("[data-finished]")).toBeNull();
  expect(front()).toEqual(landings.map(({ photo }) => photo));
});
