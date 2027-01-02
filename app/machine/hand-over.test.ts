// @vitest-environment happy-dom
import { act, cloneElement, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Over, Page } from "../over";
import { GoBack } from "../go-back";
import { SpritesBox } from "./box";
import { lastSaid, openedFromBox, startsAs } from "./hand-over";
import { CHEST_GOES } from "./buy";
import { Input } from "./input";
import { Cabinet, Machine } from "./machine";
import styles from "./machine.module.css";

vi.mock("./coin", async (original) => ({ ...(await original<object>()), drawCoin: () => {} })); // it needs a canvas
/** The sprites that set off, in place of the canvas they are drawn on. */
let flights: { path: string; from: object; back: boolean }[] = [];
vi.mock("./travel", async (original) => ({
  ...(await original<object>()),
  onPicture: () => ({ image: document.createElement("canvas"), at: MIDAIR }),
  onTile: () => TILE,
  inFlight: () => flights.at(-1) && { ...flights.at(-1), image: document.createElement("canvas"), at: MIDAIR, open: 0.5 },
  fly: (way: (typeof flights)[number]) => (flights.push(way), () => (flights = [])),
}));
vi.mock("./picture", async (original) => ({ ...(await original<object>()), drawPicture: () => {}, pictureOn: () => ({ size: { width: 1, height: 1 }, behind: { color: "red" }, stickers: [{}] }) }));
vi.mock("next/navigation", () => ({ usePathname: () => location.pathname, useRouter: () => ({}) }));

const MIDAIR = { x: 1, y: 1, width: 1, height: 1 };
const TILE = { x: 2, y: 2, width: 2, height: 2 };

/** What moved, and how each move started: the machine's own first. */
let moves: { part: Element; frames: Record<string, unknown>[]; how: KeyframeAnimationOptions; end: () => void }[];
let still: boolean;
let root: Root;
/** Where each page has its machine. */
const TOPS: Record<string, number> = { "/sign-in": 200, "/": 100, "/coins": 180, "/privacy": 60, "/pricing": 120 };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: still, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("CSSAnimation", class {});
  vi.stubGlobal("requestAnimationFrame", (next: () => void) => setTimeout(next));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return new Proxy({}, { get: (_, name) => (name === "canvas" ? this : () => ({ data: [], width: 0 })), set: () => true }) as never;
  });
  Object.assign(Element.prototype, {
    getAnimations: () => [],
    animate(this: Element, frames: Record<string, unknown>[], how: KeyframeAnimationOptions) {
      let end = () => {};
      const finished = new Promise<void>((done) => (end = done));
      moves.push({ part: this, frames, how, end });
      return { finished, cancel: () => {}, finish: () => {}, pause: () => {}, updatePlaybackRate: () => {} };
    },
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const inside = this.closest("[data-stands]")?.getAttribute("data-stands") ?? "/";
    return { x: 10, y: this.closest("[data-machine]") ? TOPS[inside] : 20, width: 300, height: 400 } as DOMRect;
  });
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get: () => document.body });
  moves = [];
  still = false;
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const input = (buying: boolean, photo?: string, coins: object | undefined = buying ? {} : undefined) =>
  createElement(Input, { photo, box: createElement(SpritesBox, { sprites: ["one", "two"].map((run) => ({ run, sprite: "data:,", size: { width: 16, height: 32, columns: 16 } as never, minutes: 5 })) }), buying, coins, head: buying ? createElement(GoBack) : undefined, left: 1, spending: false, busy: false, onPack: () => {}, onPick: () => {} });
const PAGES: Record<string, () => React.ReactNode> = {
  "/sign-in": () => createElement(Cabinet, { title: "Sign in", head: createElement(GoBack), screen: createElement("form", { "data-screen": "" }, createElement("button", {}, "Google")), keys: null }),
  "/": () => input(false),
  "/coins": () => input(true),
  "/warned": () => cloneElement(input(false), { problem: { title: "No photo" } }),
  ...Object.fromEntries(["/sprite/one", "/sprite/two"].map((path) => [path, () => createElement(Cabinet, { title: "Done", head: createElement(GoBack), screen: createElement("div", { className: styles.screen, "data-screen": "", "data-finished": "" }, createElement("canvas", { role: "img" })), keys: null })])),
  "/privacy": () => createElement(Cabinet, { title: "Privacy", head: createElement(GoBack), screen: createElement("div", { "data-screen": "" }), keys: null }),
};
PAGES["/pricing"] = () =>
  createElement("div", {},
    createElement("div", { "data-board": "" }, "Pricing"),
    createElement(Cabinet, { title: "Free", plain: true, head: createElement(GoBack), screen: createElement("div", { "data-screen": "", "data-text": "" }), keys: null }),
    createElement("div", { "data-beside": "" }, createElement("p", {}, "Paid")),
  );
const standsAt = (path: string) => createElement("div", { key: path, "data-stands": path }, createElement(Machine, { face: "input" } as React.ComponentProps<typeof Machine>, PAGES[path]()));
/** Goes to a page. `shown`: the browser has shown the way itself, as a phone's swipe back does. */
async function go(path: string, shown = false, /** The page that a policy page lies over. */ under = path) {
  history.replaceState(null, "", path);
  if (shown) dispatchEvent(Object.assign(new Event("popstate"), { hasUAVisualTransition: true }));
  moves = [];
  await act(async () => root.render(createElement(Page as React.ComponentType, null, standsAt(under), under === path ? null : createElement(Over as React.ComponentType, null, standsAt(path)))));
}
/** Where the machine starts, seen from its own place, and where it ends. */
const body = () => {
  const frames = moves.find(({ part }) => part.matches("[data-machine]"))?.frames;
  return frames && [frames[0].top, frames.at(-1)!.top];
};
/** The way there is over. */
const arrive = () => act(async () => moves.forEach(({ end }) => end()));
const extra = () => document.querySelectorAll(`[data-machine] > .${styles.old}`).length;

test("the next page's machine starts where the last one stood", async () => {
  await go("/");
  expect(body()).toBeUndefined();
  await go("/coins");
  expect(body()).toEqual(["-80px", "0px"]);
  await go("/privacy");
  expect(body()).toEqual(["120px", "0px"]);
  await go("/");
  expect(body()).toEqual(["-40px", "0px"]);
});

test("what was on the last machine is gone once the next one has arrived", async () => {
  await go("/privacy");
  await go("/");
  expect(extra()).toBeGreaterThan(0);
  await arrive();
  expect(extra()).toBe(0);
});

test("the coins page starts as the home page's machine and then changes", async () => {
  await go("/");
  const seen: string[] = [];
  const watch = new MutationObserver(() => seen.push(...[...document.querySelectorAll("[data-buying]")].map((one) => one.getAttribute("data-buying")!)));
  watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-buying"] });
  await go("/coins");
  await vi.waitFor(() => act(async () => expect(document.querySelector("[data-buying]")!.getAttribute("data-buying")).toBe("true")));
  watch.disconnect();
  expect(seen[0]).toBe("false");
});

test("the home page starts as the page of packs that already looks like it, also after paying", async () => {
  await go("/coins");
  expect(startsAs()).toEqual({ buying: true, coins: {}, first: 0 });
  const paid = async (buying: boolean) => act(async () => root.render(createElement("div", {}, createElement(Machine, { face: "input" } as React.ComponentProps<typeof Machine>, input(buying, undefined, { added: 30 })))));
  await paid(true);
  expect(startsAs()).toBeUndefined();
  await paid(false);
  expect(startsAs()).toEqual({ buying: false, coins: undefined, first: 0 });
});

test("a strip on a page that starts as the last one opens once the machine has arrived", async () => {
  await go("/coins");
  await go("/warned");
  const strip = () => document.querySelector<HTMLElement>("[data-fold]")!;
  expect([strip().hidden, strip().style.display]).toEqual([false, "none"]);
  await arrive();
  expect(strip().style.display).toBe("");
});

test("a chest that still pops in as the page changes goes on from there on the next one", async () => {
  await go("/coins");
  await vi.waitFor(() => act(async () => expect(document.querySelector("[data-buying]")!.getAttribute("data-buying")).toBe("true")));
  const pops = new Map<Element, { currentTime: number }>();
  /** One with 400 ms in all, and 100 of them gone. */
  const pop = (part: Element) => pops.get(part) ?? pops.set(part, Object.assign(new CSSAnimation(), { currentTime: 100, effect: { getComputedTiming: () => ({ endTime: 400 }) }, play: () => {}, finish(this: { currentTime: number }) { this.currentTime = 400; } })).get(part)!;
  vi.spyOn(Element.prototype, "getAnimations").mockImplementation(function (this: Element, how) {
    const parts = [...document.querySelectorAll(`.${styles.offer} > *`)].filter((part) => part === this || (how?.subtree && this.contains(part) && this.matches("[data-machine]")));
    return parts.map(pop) as never;
  });
  await go("/");
  const next = document.querySelector("[data-stands='/']")!;
  expect([...pops].filter(([part]) => next.contains(part) || !part.isConnected).map(([, { currentTime }]) => currentTime)).not.toContain(400);
});

test("the sign has nothing to turn from after a page with a title", async () => {
  await go("/coins");
  await vi.waitFor(() => act(async () => expect(document.querySelector("[data-asks=true]")).not.toBeNull()));
  await go("/privacy");
  expect(lastSaid()).toBeUndefined();
});

const boxMoves = () => moves.filter(({ part }) => part.closest("section") && !part.matches("[data-machine]"));
const ends = ({ how }: (typeof moves)[number]) => Number(how.delay ?? 0) + Number(how.duration);

test("the box closes on the way to a page without it, without a fade and in the time that the machine moves, and opens the other way round", async () => {
  await go("/");
  await go("/sign-in");
  const { duration } = moves.find(({ part }) => part.matches("[data-machine]"))!.how as { duration: number };
  expect(boxMoves().map(({ part, how }) => [part.localName, how.direction])).toEqual([["section", undefined], ["li", "normal"], ["li", "normal"], ["h2", "normal"], ["p", "normal"], ["section", "normal"], ["section", "normal"]]);
  expect(Math.max(...boxMoves().map(ends))).toBe(duration); // the first, with the machine
  expect(JSON.stringify(boxMoves().map(({ frames }) => frames))).not.toContain("opacity");
  await arrive();
  await go("/");
  expect(boxMoves().map(({ part, how }) => [part.localName, how.direction])).toEqual([["section", undefined], ["li", "reverse"], ["li", "reverse"], ["h2", "reverse"], ["p", "reverse"], ["section", "reverse"], ["section", "reverse"]]);
  expect(Math.max(...boxMoves().map(ends))).toBe(duration);
});

test("the box stays on the way to another page that has it, and only goes with the machine", async () => {
  await go("/");
  await go("/coins");
  expect(boxMoves().map(({ part, frames }) => [part.localName, Object.keys(frames[0])])).toEqual([["section", ["left", "top", "width"]]]);
});

test("a page that is empty at the same address comes in with the same moves, and any other machine there is just there", async () => {
  const deleted = (empties: boolean) => createElement(Cabinet, { title: "No sprite here", screen: createElement("div", { "data-screen": "", ...(empties && { "data-empties": "" }) }), keys: null });
  const shown = PAGES["/sprite/one"];
  for (const empties of [false, true]) {
    await go("/sprite/one");
    await arrive();
    moves = [];
    PAGES["/sprite/one"] = () => deleted(empties);
    await act(async () => root.render(createElement(Page as React.ComponentType, null, createElement("div", { key: `${empties}`, "data-stands": "/sprite/one" }, standsAt("/sprite/one")))));
    expect([!!body(), extra() > 0]).toEqual([empties, empties]);
    PAGES["/sprite/one"] = shown;
    await arrive();
  }
});

test("the sign turns over to the words of a page without a sprite", async () => {
  await go("/");
  const shown = PAGES["/sprite/one"];
  PAGES["/sprite/one"] = () => createElement(Cabinet, { says: "No sprite here", screen: createElement("div", { "data-screen": "" }), keys: null });
  await go("/sprite/one");
  PAGES["/sprite/one"] = shown;
  expect(document.querySelector(`.${styles.block}`)?.textContent).toBe("Trainer spriteNo sprite here");
});

test("a chosen photo flips in where the chest was, once that has gone, and doesn't grow there", async () => {
  const [, home] = [await go("/coins"), PAGES["/"]];
  PAGES["/"] = () => input(false, "blob:photo");
  try {
    await go("/");
    await act(() => new Promise((done) => setTimeout(done, 20))); // it stands as the page of packs did for one frame
  } finally {
    PAGES["/"] = home;
  }
  const photo = document.querySelector("div[data-part]:has(> [data-photo])")!;
  const flips = moves.filter(({ part }) => part === photo);
  expect(flips.map(({ how }) => how.delay)).toEqual([CHEST_GOES]);
  expect(photo.hasAttribute("data-enters")).toBe(false);
});

test("only a sprite in the box under the machine in view opens from there", async () => {
  await go("/");
  expect(openedFromBox("one")).toBe(true);
  expect(openedFromBox("another")).toBe(false);
  await go("/privacy");
  expect(openedFromBox("one")).toBe(false);
});

test("nothing on the way is see-through", async () => {
  await go("/");
  for (const path of ["/sign-in", "/", "/privacy", "/coins", "/"]) {
    await go(path);
    const films = moves.filter(({ part, frames }) => part.closest("[data-machine]") && frames.length > 9); // those made frame by frame
    expect(films.length, path).toBeGreaterThan(0);
    expect(JSON.stringify(films.map(({ frames }) => frames)), path).not.toContain("opacity");
    await arrive();
  }
});

test("a way whose start is chosen again runs back on the page that comes in, over the one that it leads to", async () => {
  await go("/");
  await go("/sign-in");
  const leaving = document.querySelector("[data-stands='/sign-in'] main")!;
  await go("/");
  const mains = [...document.querySelectorAll<HTMLElement>("main")];
  expect(mains).toHaveLength(2);
  expect(mains[1]).toBe(leaving);
  expect([mains[1].inert, mains[1].style.pointerEvents]).toEqual([true, "none"]);
  expect(moves.filter(({ part }) => part.matches("[data-machine]"))).toEqual([]); // no second way over the first
  await vi.waitFor(() => expect(document.querySelectorAll("main")).toHaveLength(1), 3000);
  expect(document.querySelector("[style*=opacity]")).toBeNull();
});

test("a page under a policy page is still there, as it was, after the way back to it was turned round", async () => {
  await go("/");
  const home = document.querySelector("main")!;
  const look = home.getAttribute("style");
  await go("/privacy", false, "/");
  await arrive();
  await go("/");
  const older = { pause: vi.fn() }; // a tile of that page that flipped long ago, say
  home.getAnimations = () => [older] as never;
  await go("/privacy", false, "/");
  expect([home.isConnected, home.style.opacity]).toEqual([true, "1"]); // it shows the way back over the policy page
  await vi.waitFor(() => expect(home.getAttribute("style")).toBe(look), 3000);
  expect(older.pause).not.toHaveBeenCalled();
  await go("/");
  await arrive();
  expect([...document.querySelectorAll("main")]).toEqual([home]);
  expect([home.getAttribute("style"), home.inert, home.closest("[inert]")]).toEqual([look, false, null]);
});

test("a page that came in together with the policy page over it still comes in with moves once that goes", async () => {
  await go("/sign-in");
  await go("/privacy", false, "/"); // Back, to both at once
  expect(body()).toEqual(["140px", "0px"]);
  await arrive();
  await go("/");
  expect(body()).toEqual(["-40px", "0px"]);
});

test("a sprite that is opened while another one flies home starts from its own tile", async () => {
  await go("/");
  await go("/sprite/one");
  expect(flights).toMatchObject([{ path: "/sprite/one", from: TILE, back: false }]);
  await arrive();
  await go("/");
  expect(flights).toMatchObject([{ path: "/sprite/one", from: MIDAIR, back: true }]);
  await go("/sprite/two");
  expect(flights).toMatchObject([{ path: "/sprite/two", from: TILE, back: false }]);
  const left = [...document.querySelectorAll<HTMLElement>("[inert] a [data-sprite]")].map((one) => one.style.visibility);
  expect(left).toEqual(["", "hidden"]); // the first one is back in its tile, the second has left it
});

test.each(["/", "/coins", "/sign-in"])("between %s and the page with two machines the second one and the sign move with the first, and nothing of them is left", async (other) => {
  const both = ["[data-board]", "[data-beside]"];
  const moved = (which: string) => moves.filter(({ part, frames }) => part.matches(which) && frames.length > 9);
  await go(other);
  await go("/pricing", false, other === "/sign-in" ? "/pricing" : other); // over the page that it was opened from, as on the site
  const first = moves.find(({ part }) => part.matches("[data-machine]"))!;
  for (const which of both) {
    expect(moved(which)).toHaveLength(1);
    expect(moved(which)[0].part.ariaHidden).toBeFalsy(); // itself, and no copy
    expect([moved(which)[0].how.duration, moved(which)[0].frames.length]).toEqual([first.how.duration, first.frames.length]);
  }
  await arrive();
  expect(both.map((which) => [...document.querySelectorAll(which)].map((one) => one.outerHTML.replace(/ style="[^"]*"/, "")))).toEqual([['<div data-board="">Pricing</div>'], ['<div data-beside=""><p>Paid</p></div>']]);

  await go(other);
  for (const which of both) expect(moved(which).map(({ part }) => part.ariaHidden)).toEqual(["true"]); // a copy, on its way out
  await arrive();
  expect(document.querySelectorAll(both.join())).toHaveLength(0);
});

test("a second machine that stands under the first keeps its height on the way out, also where the page is scrolled down to it", async () => {
  const places = vi.mocked(Element.prototype.getBoundingClientRect);
  const was = places.getMockImplementation()!;
  await go("/coins");
  await go("/pricing", false, "/coins");
  await arrive();
  places.mockImplementation(function (this: Element) {
    if (this.closest("[data-beside]")) return { x: 10, y: 20, width: 300, height: 700 } as DOMRect;
    return this.closest('[data-stands="/pricing"] [data-machine]') ? ({ x: 10, y: -900, width: 300, height: 900 } as DOMRect) : was.call(this);
  });
  await go("/coins");
  const { frames } = moves.find(({ part }) => part.matches("[data-beside]"))!;
  expect(frames[0]).toEqual({ top: expect.any(String) });
  expect(parseFloat(frames.at(-1)!.top as string)).toBeGreaterThan(parseFloat(frames[0].top as string)); // down, out of the window
});

test("a third page ends a way that runs back, with one machine left", async () => {
  await go("/");
  await go("/sign-in");
  await go("/");
  await go("/coins");
  await arrive();
  expect(document.querySelectorAll("[data-machine]")).toHaveLength(1);
  expect(document.querySelector("[style*=opacity]")).toBeNull();
});

// The last one here, because the swipe is remembered for a second.
test("nothing moves for somebody who asked for that, nor after a swipe back that the browser has shown", async () => {
  still = true;
  await go("/");
  await go("/coins");
  expect([body(), extra(), document.querySelector("[data-buying]")!.getAttribute("data-buying")]).toEqual([undefined, 0, "true"]);
  await go("/pricing");
  expect([moves.filter(({ part }) => part.matches("[data-board], [data-beside], [data-machine]")), extra()]).toEqual([[], 0]);
  still = false;
  await go("/", true);
  expect([body(), extra()]).toEqual([undefined, 0]);
});
