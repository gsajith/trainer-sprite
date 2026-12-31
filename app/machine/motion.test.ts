// @vitest-environment happy-dom
// What comes and goes on the machine: with reduced motion at once, and in either case nothing is left hidden, inert or doubled.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LOOK } from "@/lib/look";
import { PaidKeys } from "./buy";
import { Input } from "./input";
import { Slot } from "./slot";
import { Swap } from "./swap";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
// These need a canvas, which the fake DOM doesn't have.
vi.mock("../lineup/edge", () => ({ Edge: () => null }));
vi.mock("./chest", () => ({ Chest: () => null }));
vi.mock("./coin", async (original) => ({ ...(await original<object>()), drawCoin: () => {} }));

let still = false;
let root: Root;
let body: HTMLElement;
beforeEach(() => {
  still = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") && still, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  vi.spyOn(Element.prototype, "animate").mockImplementation(() => ({ cancel: () => {}, finish: () => {}, finished: new Promise(() => {}) }) as never);
  body = document.createElement("div");
  root = createRoot(body);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (node: ReactNode) => act(async () => root.render(node));
const pass = (time: number) => act(() => vi.advanceTimersByTimeAsync(time));
/** One frame, which is as soon as anything can be. */
const FRAME = 20;
const count = () => body.querySelector("[data-digits]")!.lastElementChild!.textContent;

test.each([[false, 380], [true, 0]])("two sets of keys change places, there and back, and only the one that is there stays (reduced motion: %s)", async (reduced, time) => {
  still = reduced;
  const swap = (second: boolean) => createElement(Swap, { second, first: "one", next: "two" });
  await show(swap(false));
  for (const [second, words] of [[true, "two"], [false, "one"]] as const) {
    await show(swap(second));
    if (!reduced) expect(body.textContent).toBe("onetwo");
    await pass(time);
    expect(body.textContent).toBe(words);
    expect(body.querySelector("[inert], [data-moves]")).toBeNull();
  }
});

test.each([[false, 2000], [true, FRAME]])("a coin that goes in leaves the right count and the next coin (reduced motion: %s)", async (reduced, time) => {
  still = reduced;
  const slot = (spending: boolean) => createElement(Slot, { left: 10, spending, look: LOOK });
  await show(slot(false));
  expect(count()).toBe("10 coins");
  await show(slot(true));
  await pass(time);
  expect(count()).toBe("9 coins");
  const coins = [...body.querySelectorAll("canvas")];
  expect(coins).toHaveLength(1);
  expect(coins[0].hidden || coins[0].style.visibility).toBe("");
});

test.each([[7, 107], [0, 10], [998, 1008]])("after paying the count climbs from %i to %i, and with reduced motion it is there at once", async (from, to) => {
  const seen = new Set<string | null>();
  const slot = (key: string) => createElement(PaidKeys, { key, added: to - from, left: to, onPress: () => {} });
  await show(slot("moves"));
  for (let i = 0; i < 100; i++) {
    seen.add(count());
    await pass(FRAME);
  }
  expect(seen.size).toBeGreaterThan(5);
  expect([...seen].map((one) => parseInt(one!))).toEqual([...seen].map((one) => parseInt(one!)).sort((a, b) => a - b));
  expect(count()).toBe(`${to} coins`);
  still = true;
  await show(slot("still"));
  await pass(0);
  expect(count()).toBe(`${to} coins`);
});

test("the chest and its words shrink from the size they have, as numbers: Chromium doesn't move from a matrix to nothing", async () => {
  const input = (buying: boolean) => createElement(Input, { left: 0, spending: false, buying, onBuying: () => {}, onPack: () => {}, busy: false, main: { label: "Make", press: () => {} }, onPick: () => {} });
  vi.stubGlobal("DOMMatrix", class { a = 0.7; });
  await show(input(true));
  vi.mocked(Element.prototype.animate).mockClear();
  await show(input(false));
  const shrinks = vi.mocked(Element.prototype.animate).mock.calls.map(([frames]) => (frames as PropertyIndexedKeyframes).transform).filter((one) => Array.isArray(one) && one.at(-1) === "scale(0)");
  expect(shrinks.length).toBeGreaterThan(1);
  for (const one of shrinks) expect(one).toEqual(["scale(0.7)", "scale(0)"]);
});

test("the chest that goes keeps the words that it had, when the page after that of packs has none", async () => {
  const input = (buying: boolean) => createElement(Input, { left: 1, spending: false, buying, coins: buying ? {} : undefined, onBuying: () => {}, onPack: () => {}, busy: false, main: { label: "Make", press: () => {} }, onPick: () => {} });
  await show(input(true));
  await show(input(false));
  const words = body.querySelector("[inert] h2")!;
  expect(words.textContent).toBe("1 coin makes 1 sprite");
});

test.each([[false, 400], [true, 0]])("the chest and Back are gone once the packs are put away, and what was under them works again (reduced motion: %s)", async (reduced, time) => {
  still = reduced;
  const input = (buying: boolean) => createElement(Input, { left: 0, spending: false, buying, onBuying: () => {}, onPack: () => {}, busy: false, photo: "blob:photo", main: { label: "Make", press: () => {} }, onPick: () => {} });
  const button = (label: string) => [...body.querySelectorAll("button")].find((one) => one.firstElementChild?.textContent?.includes(label) || one.firstChild?.nodeValue?.includes(label)); // not the words that fade away
  await show(input(false));
  await show(input(true));
  await pass(1000);
  expect(button("Change")).toBeUndefined();
  expect(button("Back")!.inert).toBe(false);
  await show(input(false));
  await pass(time);
  expect(button("Back")).toBeUndefined();
  expect(body.textContent).not.toContain("out of");
  expect(button("Change")!.inert).toBe(false);
  expect(button("Make")!.closest("[inert]")).toBeNull();
});
