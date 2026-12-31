// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { act, type ComponentProps, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EVERY, FOLD } from "./fold";
import { EXAMPLES, Input } from "./input";

// It paints on a canvas, which the fake DOM doesn't have.
vi.mock("../lineup/edge", () => ({ Edge: () => null }));
vi.mock("./slot", () => ({ Slot: () => null }));
vi.mock("./reshape", async (original) => ({ ...(await original<object>()), reshape: () => {} }));

let steps: Animation[] = [];
const animate = vi.fn(() => {
  const move = { cancel: () => {}, updatePlaybackRate: vi.fn(), onfinish: null } as unknown as Animation;
  steps.push(move);
  return move;
});

beforeEach(() => {
  steps = [];
  animate.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  Object.assign(HTMLElement.prototype, { animate });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function row(more: Partial<ComponentProps<typeof Input>> = {}) {
  const body = document.createElement("div");
  const root = createRoot(body);
  const show = (props: Partial<ComponentProps<typeof Input>>) => act(async () => root.render(createElement(Input, { spending: false, buying: false, onPack: () => {}, busy: false, onPick: () => {}, ...props })));
  await show(more);
  return {
    show,
    names: () => [...body.querySelectorAll("[data-example]:not([data-waits]) img[src$='photo.jpg']")].map((photo) => photo.getAttribute("src")!.split("/")[2]),
    wait: () => act(() => vi.advanceTimersByTimeAsync(EVERY)),
    ends: () => act(async () => steps.splice(0).forEach((move) => move.onfinish?.({} as AnimationPlaybackEvent))),
  };
}

test("every few seconds the row steps one place to the right, through all eight and round again", async () => {
  const { names, wait, ends } = await row();
  expect(names()).toEqual(["jersey", "couple", "crouch"]);
  await wait();
  expect(names()).toEqual(["beige", "jersey", "couple", "crouch"]); // the crouch is on its way out
  expect(animate).toHaveBeenCalledTimes(4);
  expect(animate).toHaveBeenLastCalledWith(expect.anything(), { duration: FOLD, fill: "forwards" });
  await ends();
  expect(names()).toEqual(["beige", "jersey", "couple"]);

  const arrived = ["beige"];
  for (let i = 1; i < 8; i++) {
    await wait();
    await ends();
    arrived.push(names()[0]);
  }
  expect(arrived).toEqual(["beige", "hat", "sweater", "bob", "coat", "crouch", "couple", "jersey"]);
  expect(names()).toEqual(["jersey", "couple", "crouch"]);
});

test.each<[string, Partial<ComponentProps<typeof Input>>]>([["a photo is looked at", { busy: true }], ["a sprite is made", { stage: "waiting" }]])("the row holds while %s, and goes on after it", async (_when, props) => {
  const { show, names, wait } = await row(props);
  await wait();
  expect(names()).toEqual(["jersey", "couple", "crouch"]);
  await show({});
  await wait();
  expect(names()[0]).toBe("beige");
});

test("a step that is on its way when the key is pressed ends sooner", async () => {
  const { show, wait } = await row();
  await wait();
  await show({ stage: "pressed" });
  for (const move of steps) expect(move.updatePlaybackRate).toHaveBeenCalledWith(3);
});

test("the row holds for visitors who ask for less motion", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  const { names, wait } = await row();
  await wait();
  expect(names()).toEqual(["jersey", "couple", "crouch"]);
});

test("the row waits for the next photo", async () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const { names, wait } = await row();
  await wait();
  expect(names()).toEqual(["jersey", "couple", "crouch"]);
});

test("every public photo is one of the row's, and has its source", () => {
  const folders = readdirSync("public/examples", { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const sources = readFileSync("public/examples/SOURCES.md", "utf8");
  expect(folders.sort()).toEqual(EXAMPLES.map(({ name }) => name).sort());
  for (const name of folders) expect(sources).toMatch(new RegExp(`^\\| \`${name}\` \\| [^|]+ \\| [^|]*(https://unsplash.com/photos/|cleared for the site by the owner)`, "m"));
});
