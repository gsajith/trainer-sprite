// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Tuner } from "../screens/tuner";
import { Chest } from "./chest";
import { CHEST, chestPainter, FLAT, flight, PILE } from "./chest-art";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/screens", useSearchParams: () => new URLSearchParams() }));
vi.mock("../sprite-screen", () => ({ SpriteScreen: () => null })); // the home page, which /screens shows first
const paint = vi.fn<ReturnType<typeof chestPainter>>();
vi.mock("./chest-art", async (original) => ({ ...(await original<typeof import("./chest-art")>()), chestPainter: () => paint }));

let still = false;
let root: ReturnType<typeof createRoot>;
let host: HTMLElement;
beforeEach(() => {
  still = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") && still, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return { canvas: this, drawImage() {} } as never;
  });
  vi.useFakeTimers({ toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  paint.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  history.replaceState(null, "", "/");
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const button = () => host.querySelector<HTMLButtonElement>("button[aria-label*=chest]")!;
const press = () => act(async () => button().click());
/** What the last picture shows: how many coins the pile has, and the coins out of it. */
const shown = () => {
  const [, left, coins] = paint.mock.lastCall!;
  return { left, coins };
};
const lands = () => act(async () => vi.advanceTimersByTime(2000));

test("the full chest holds 25 coins in nine stacks, and no coin leaves before the one on top of it", () => {
  expect(PILE).toHaveLength(25);
  const stacks = Map.groupBy(PILE, (coin) => coin.stack);
  expect(stacks.size).toBe(9);
  for (const coins of stacks.values()) expect(coins.map((coin) => coin.y)).toEqual(coins.map((coin) => coin.y).sort((a, b) => a - b));
});

test("a coin flies up from its place in the pile and comes down on its spot, with a bounce", () => {
  const [from, to] = [PILE[0], { x: 20, y: 90 }];
  const path = Array.from({ length: 2000 }, (_, i) => flight(from, to, 30, i / 1000)).filter((at) => !!at);
  expect(path[0]).toMatchObject({ x: from.x, y: from.y });
  expect(Math.min(...path.map((at) => at.y))).toBeCloseTo(from.y - 30, 1);
  expect(path.at(-1)!.x).toBeCloseTo(to.x, 0);
  expect(path.at(-1)!.y).toBeCloseTo(to.y, 0);
  expect(path.at(-1)!.pose).toEqual(FLAT);
  expect(Math.max(...path.map((at) => at.y))).toBeLessThanOrEqual(to.y + 0.001);
  const hit = path.findIndex((at) => at.y > to.y - 1);
  expect(path.slice(hit).some((at) => at.y < to.y - 3)).toBe(true);
});

test("each press takes one coin from the pile and lands one on the ground, until the chest is empty", async () => {
  await act(async () => root.render(createElement(Chest)));
  expect(shown()).toEqual({ left: 25, coins: [] });
  await press();
  expect(shown()).toMatchObject({ left: 24, coins: [{ x: PILE[0].x, y: PILE[0].y }] });
  for (let presses = 1; presses <= 25; presses++) {
    if (presses > 1) await press();
    await lands();
    const { left, coins } = shown();
    expect([left, coins.length]).toEqual([25 - presses, presses]);
    for (const { x, y, pose } of coins) {
      expect(pose).toEqual(FLAT);
      expect(x).toBeGreaterThanOrEqual(10);
      expect(x).toBeLessThanOrEqual(CHEST.width - 10);
      expect(y).toBeGreaterThan(CHEST.height - 20);
    }
  }
  expect(button().getAttribute("aria-disabled")).toBe("true");
  await press();
  await lands();
  expect(button().getAttribute("aria-label")).toBe("The treasure chest is empty");
  expect([shown().left, shown().coins.length]).toEqual([0, 25]);
});

test("under reduced motion the coin lies on the ground at once", async () => {
  still = true;
  await act(async () => root.render(createElement(Chest)));
  await press();
  expect(shown().left).toBe(24);
  expect(shown().coins).toHaveLength(1);
  expect(shown().coins[0].y).toBeGreaterThan(CHEST.height - 20);
});

test("it is a button with a name, and loads no picture", async () => {
  await act(async () => root.render(createElement(Chest)));
  expect(button().type).toBe("button");
  expect(button().getAttribute("aria-label")).toBe("Throw a coin out of the treasure chest");
  expect(host.querySelector("img, image, [style*=url]")).toBeNull();
  for (const file of ["chest.tsx", "chest-art.ts", "chest.module.css"]) expect(readFileSync(`app/machine/${file}`, "utf8")).not.toMatch(/url\(|new Image|\.png|data:/);
});

test("on /screens a press reaches the chest", async () => {
  history.replaceState(null, "", "/screens?state=chest&bare");
  const you = { photo: "data:,", sprite: "data:," };
  await act(async () => root.render(createElement(Tuner, { pairs: [], you, low: { photo: "data:,", person: { top: 0, bottom: 1, left: 0, right: 1 } }, creatures: { list: "data:,", pictures: "" }, groups: { wide: you, square: you, tall: you }, fonts: {} })));
  await press();
  expect(shown().left).toBe(24);
});
