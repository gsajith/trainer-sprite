// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Page } from "../over";
import { GoBack } from "../go-back";
import { Input } from "./input";
import { Cabinet, Machine } from "./machine";

vi.mock("./coin", async (original) => ({ ...(await original<object>()), drawCoin: () => {} })); // it needs a canvas
vi.mock("next/navigation", () => ({ usePathname: () => location.pathname, useRouter: () => ({}) }));

/** What moved, and how each move started: the machine's own first. */
let moves: { part: Element; frames: Record<string, unknown[]>; end: () => void }[];
let still: boolean;
let root: Root;
/** Where each page has its machine. */
const TOPS: Record<string, number> = { "/": 100, "/coins": 180, "/privacy": 60 };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: still, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("CSSAnimation", class {});
  vi.stubGlobal("requestAnimationFrame", (next: () => void) => setTimeout(next));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: () => {}, clearRect: () => {} } as never);
  Object.assign(Element.prototype, {
    getAnimations: () => [],
    animate(this: Element, frames: Record<string, unknown[]>) {
      let end = () => {};
      const finished = new Promise<void>((done) => (end = done));
      moves.push({ part: this, frames, end });
      return { finished, cancel: () => {}, finish: () => {}, updatePlaybackRate: () => {} };
    },
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const inside = this.closest("[data-stands]")?.getAttribute("data-stands") ?? "/";
    return { x: 10, y: this.closest("[data-machine]") ? TOPS[inside] : 20, width: 300, height: 400 } as DOMRect;
  });
  moves = [];
  still = false;
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const input = (buying: boolean) =>
  createElement(Input, { buying, coins: buying ? {} : undefined, head: buying ? createElement(GoBack) : undefined, left: 1, spending: false, busy: false, onPack: () => {}, onPick: () => {} });
const PAGES: Record<string, () => React.ReactNode> = {
  "/": () => input(false),
  "/coins": () => input(true),
  "/privacy": () => createElement(Cabinet, { title: "Privacy", head: createElement(GoBack), screen: createElement("div", { "data-screen": "" }), keys: null }),
};
/** Goes to a page. `shown`: the browser has shown the way itself, as a phone's swipe back does. */
async function go(path: string, shown = false) {
  history.replaceState(null, "", path);
  if (shown) dispatchEvent(Object.assign(new Event("popstate"), { hasUAVisualTransition: true }));
  moves = [];
  await act(async () => root.render(createElement(Page as React.ComponentType, null, createElement("div", { key: path, "data-stands": path }, createElement(Machine, { face: "input" } as React.ComponentProps<typeof Machine>, PAGES[path]())))));
}
const body = () => moves.find(({ part }) => part.matches("[data-machine]"))?.frames.translate;
const extra = () => document.querySelectorAll("[data-machine] > div[aria-hidden=true]").length;

test("the next page's machine starts where the last one stood", async () => {
  await go("/");
  expect(body()).toBeUndefined();
  await go("/coins");
  expect(body()).toEqual(["0px -80px", "0px 0px"]);
  await go("/privacy");
  expect(body()).toEqual(["0px 120px", "0px 0px"]);
  await go("/");
  expect(body()).toEqual(["0px -40px", "0px 0px"]);
});

test("what was on the last machine is gone once the next one has arrived", async () => {
  await go("/privacy");
  await go("/");
  expect(extra()).toBeGreaterThan(0);
  await act(async () => moves.forEach(({ end }) => end()));
  expect(extra()).toBe(0);
});

test("the coins page starts as the home page's machine and then changes", async () => {
  await go("/");
  const seen: string[] = [];
  const watch = new MutationObserver(() => seen.push(document.querySelector("[data-buying]")!.getAttribute("data-buying")!));
  watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-buying"] });
  await go("/coins");
  await vi.waitFor(() => act(async () => expect(document.querySelector("[data-buying]")!.getAttribute("data-buying")).toBe("true")));
  watch.disconnect();
  expect(seen[0]).toBe("false");
});

test("nothing moves for somebody who asked for that, nor after a swipe back that the browser has shown", async () => {
  still = true;
  await go("/");
  await go("/coins");
  expect([body(), extra(), document.querySelector("[data-buying]")!.getAttribute("data-buying")]).toEqual([undefined, 0, "true"]);
  still = false;
  await go("/", true);
  expect([body(), extra()]).toEqual([undefined, 0]);
});
