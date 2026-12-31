// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Checkout, SpriteScreen, type State } from "../sprite-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("./coin", async (original) => ({ ...(await original<object>()), drawCoin: () => {} })); // it needs a canvas

const onBuying = vi.fn();
const onPack = vi.fn();
let root: Root;
let body: HTMLElement;
/** Somebody who asked for less motion. */
let still = true;

beforeEach(() => {
  still = true;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: still, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  for (const mock of [onBuying, onPack]) mock.mockClear();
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

type Shown = { left?: number; dialog?: boolean; state?: State; forSale?: boolean; checkout?: Checkout };
const show = ({ state = { step: "ready" }, forSale = true, ...more }: Shown) => act(async () => root.render(createElement(SpriteScreen, { account: "guest", photo: "blob:photo", state, forSale, onBuying, onPack, onNew: () => {}, onMake: () => {}, ...more })));
const slot = () => [...body.querySelectorAll<HTMLElement>("[data-machine] [class*=slot]")].at(-1)!;
const dialog = () => body.querySelector("dialog");
const packs = (within: Element) => [...within.querySelectorAll<HTMLElement>("[data-buy] button")];

test.each([1, 10])("a press on any part of the slot asks for the packs, with %s left", async (left) => {
  await show({ left });
  for (const part of [slot(), ...slot().querySelectorAll("*")]) await act(async () => part.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  expect(onBuying.mock.calls.length).toBe(1 + slot().querySelectorAll("*").length);
  expect(onBuying).toHaveBeenLastCalledWith(true, "coin slot");
  expect(slot().getAttribute("aria-haspopup")).toBe("dialog");
});

test.each<[string, Shown]>([
  ["the photo is looked at", { left: 1, state: { step: "checking" } }],
  ["a sprite is drawn", { left: 1, state: { step: "drawing", run: "1" } }],
  ["nobody knows the coins", {}],
  ["nothing is for sale", { left: 1, forSale: false }],
])("the slot does nothing while %s", async (_when, shown) => {
  await show(shown);
  await act(async () => slot().click());
  expect(onBuying).not.toHaveBeenCalled();
});

test("the dialog has the machine's own pack keys and says what a coin makes", async () => {
  await show({ left: 0 });
  await act(async () => root.render(null));
  await show({ left: 3, dialog: true });
  expect(dialog()!.open).toBe(true);
  expect(document.getElementById(dialog()!.getAttribute("aria-labelledby")!)!.textContent).toBe("Need coins?");
  expect(document.getElementById(dialog()!.getAttribute("aria-describedby")!)!.textContent).toBe("1 coin makes 1 sprite");
  expect(packs(dialog()!).map((key) => key.textContent)).toEqual(["10 coins$3", "30 coins$9$7instead of $9Save $2", "100 coins$30$20instead of $30Save $10"]);
  await act(async () => packs(dialog()!)[1].click());
  expect(onPack).toHaveBeenCalledExactlyOnceWith(30);
  await show({ left: 3, dialog: true, checkout: { failed: true } });
  expect(dialog()!.querySelector("[role=alert]")!.textContent).toContain("Checkout didn't open. Try again.");
  expect(body.querySelector("[data-machine] [role=alert]")!.textContent).toBe("");
});

test.each<[string, () => void]>([
  ["its close key", () => dialog()!.querySelector<HTMLElement>("[aria-label=Close]")!.click()],
  ["Escape", () => dialog()!.dispatchEvent(new Event("cancel", { cancelable: true }))],
  ["a press beside it", () => dialog()!.click()],
])("%s closes it, and the focus is on the slot again", async (_by, close) => {
  await show({ left: 3, dialog: true });
  await act(async () => dialog()!.querySelector("h2")!.click()); // a press inside doesn't
  expect(onBuying).not.toHaveBeenCalled();
  await act(async () => close());
  expect(onBuying).toHaveBeenCalledExactlyOnceWith(false);
  expect(dialog()!.open).toBe(true);
  await show({ left: 3 });
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(slot());
});

test("it is there until it has slid away, also when the browser never says so", async () => {
  still = false;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await show({ left: 3, dialog: true });
  await show({ left: 3 });
  expect(dialog()!.dataset.leaves).toBe("true");
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(dialog()).toBeNull();
});
