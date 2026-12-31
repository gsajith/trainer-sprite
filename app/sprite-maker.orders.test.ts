// @vitest-environment happy-dom
// Plays every order of four events on the buy screen and checks its rules after each event. The tests in sprite-maker.test.ts
// play the orders that somebody thought of.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { COINS_WAIT } from "@/lib/pack";
import { BEFORE_BUYING } from "./checkout-notes";
import { SpriteMaker } from "./sprite-maker";
import { SpriteScreen } from "./sprite-screen";

vi.mock("@/lib/shrink", async (original) => ({ ...(await original<object>()), shrink: async (file: Blob) => file }));
vi.mock("@/lib/kept-photo", async (original) => ({ ...(await original<object>()), keepPhoto: async () => true })); // the real one takes a while
vi.mock("./sprite-screen", () => ({ SpriteScreen: vi.fn(() => null) }));
/** How often the page has been read again. */
let reads = 0;
const router = { refresh: () => void reads++ };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => location.pathname }));
/** The presses on a pack that have no answer yet. */
const asked: ((address: string | null) => void)[] = [];
vi.mock("./report-stage", () => ({ reportStage: () => {}, reportBack: (key: string) => sessionStorage.removeItem(key), newAttempt: () => ({ attempt: "an attempt" }) }));
vi.mock("./actions", () => ({ buyPack: () => new Promise((resolve) => asked.push(resolve)) }));

const photo = new File(["a photo"], "me.jpg", { type: "image/jpeg" });
const wrongFile = new File(["a text"], "me.txt", { type: "text/plain" });
const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
vi.spyOn(location, "replace").mockImplementation(() => {});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const EVENTS = ["open the keys", "press a pack", "the checkout's answer", "BACK", "another photo", "a wrong file", "coins arrive", "the page shown again"] as const;
type Event = (typeof EVENTS)[number];
const LENGTH = 4;
const ORDERS = Array.from({ length: EVENTS.length ** LENGTH }, (_, nr) => Array.from({ length: LENGTH }, (_, place) => EVENTS[Math.floor(nr / EVENTS.length ** place) % EVENTS.length]));

/** The first events of every order that got to one the screen doesn't offer. No order that begins with them can be played. */
const dead = new Set<string>();

const screen = () => vi.mocked(SpriteScreen).mock.lastCall![0];
/** Lets everything that is under way finish, except what waits for `asked`. */
const settle = () => act(() => new Promise<void>((resolve) => setImmediate(() => setImmediate(resolve))));

/**
 * Plays one order on a new page with a photo chosen and no coins, and with `waiting` after a payment that isn't confirmed yet.
 * Gives the rule that broke, null when none did, and "impossible" when the screen doesn't offer one of the events at its place.
 */
async function play(order: Event[], waiting: boolean): Promise<string | null> {
  sessionStorage.clear();
  if (waiting) sessionStorage.setItem(BEFORE_BUYING, "0");
  history.replaceState(null, "", waiting ? `/?${COINS_WAIT}` : "/");
  const root = createRoot(document.createElement("div"));
  let coins = 0;
  const show = () => act(async () => root.render(createElement(SpriteMaker, { forSale: true, account: "guest", credits: coins, left: coins })));
  const possible: Record<Event, () => boolean> = {
    "open the keys": () => !screen().buying && !coins,
    "press a pack": () => !!screen().buying && !screen().checkout?.opening,
    "the checkout's answer": () => asked.length > 0,
    BACK: () => !!screen().buying,
    "another photo": () => !screen().buying,
    "a wrong file": () => !screen().buying,
    "coins arrive": () => !coins,
    "the page shown again": () => true,
  };
  const happens: Record<Event, () => unknown> = {
    "open the keys": () => screen().onBuying!(true),
    "press a pack": () => screen().onPack!(30),
    "the checkout's answer": () => asked.splice(0).forEach((answer) => answer("https://checkout.stripe.com/c/1")),
    BACK: () => screen().onBuying!(false),
    "another photo": () => screen().onPhoto!(photo),
    "a wrong file": () => screen().onPhoto!(wrongFile),
    "coins arrive": () => (coins = 30),
    "the page shown again": () => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })),
  };
  try {
    await show();
    await act(async () => screen().onPhoto!(photo));
    let calledOff = false; // BACK came after the last press on a pack
    for (const [place, event] of order.entries()) {
      if (!possible[event]()) {
        dead.add([waiting, ...order.slice(0, place + 1)].join());
        return "impossible";
      }
      if (event === "press a pack") calledOff = false;
      if (event === "BACK") calledOff = true;
      const departures = assign.mock.calls.length;
      await act(async () => void happens[event]());
      if (event === "coins arrive") await show();
      await settle();
      if (screen().buying && coins) return "the pack keys are out although there are coins";
      if (calledOff && assign.mock.calls.length > departures) return "it goes to the checkout after BACK";
      if (waiting && !coins) {
        const before = reads;
        await act(() => vi.advanceTimersByTimeAsync(4500)); // it looks every 4 seconds
        if (reads === before) return "it stopped waiting for the payment";
      }
    }
    return null;
  } finally {
    // React counts a transition that never ends in the next order too.
    await act(async () => asked.splice(0).forEach((answer) => answer(null)));
    await act(async () => root.unmount());
  }
}

test("no order of four events breaks a rule of the buy screen", async () => {
  /** Each rule that broke, with the first order that broke it. */
  const broken: Record<string, string[]> = {};
  let played = 0;
  for (const waiting of [false, true])
    for (const order of ORDERS) {
      if (order.some((_, place) => dead.has([waiting, ...order.slice(0, place + 1)].join()))) continue;
      const rule = await play(order, waiting);
      if (rule === "impossible") continue;
      played++;
      if (rule) broken[rule] ??= [...(waiting ? ["waiting for a payment"] : []), ...order];
    }
  expect(broken).toEqual({});
  // Or the rules held only because nothing happened.
  expect(played).toBeGreaterThan(500);
  expect(assign).toHaveBeenCalled();
});
