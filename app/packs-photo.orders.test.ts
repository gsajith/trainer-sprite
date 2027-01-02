// @vitest-environment happy-dom
// The photo chosen on the home page, when its visitor buys coins on the page with the prices or the page of packs. First each way
// back by itself, then every order of five events around such a checkout.
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { choosePhoto } from "@/lib/kept-photo";
import { type Account, AccountMenu } from "./account";
import { Coins } from "./coins/coins";
import { CoinsView } from "./coins/coins-view";
import { Packs } from "./pricing/packs";
import { SpriteMaker } from "./sprite-maker";
import { SpriteScreen } from "./sprite-screen";

const shrink = vi.hoisted(() => vi.fn(async (file: Blob): Promise<unknown> => file));
vi.mock("@/lib/shrink", async (original) => ({ ...(await original<object>()), shrink }));
vi.mock("./sprite-screen", () => ({ SpriteScreen: vi.fn(() => null) }));
vi.mock("./coins/coins-view", () => ({ CoinsView: vi.fn(() => null) }));
vi.mock("next/navigation", () => {
  const router = { refresh: () => {}, prefetch: () => {} };
  return { useRouter: () => router, usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams() };
});
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut: async () => ({ error: null }) } }));
/** The presses on a pack that have no answer yet. */
const asked: ((address: string | null) => void)[] = [];
vi.mock("./actions", () => ({ buyPack: () => new Promise((resolve) => asked.push(resolve)) }));

const ADA = "ada@example.com";
const KEPT = "photo-coins-page";
const assign = vi.fn();
const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
/** The photo behind each address that the home page shows. */
const shown = new Map<string, Blob>();

type Shop = "/pricing" | "/coins";
let root: Root;
let body: HTMLElement;
/** Who is signed in, and who was when the page was last read. */
let visitor: string;
let seen: string;
let credits: number;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetch);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  // The one here waits for a timer.
  vi.stubGlobal(
    "FileReader",
    class {
      result = "";
      onload = () => {};
      readAsDataURL = async (photo: Blob) => {
        this.result = `data:${photo.type};base64,${Buffer.from(await photo.arrayBuffer()).toString("base64")}`;
        this.onload();
      };
    },
  );
  vi.spyOn(location, "assign").mockImplementation(assign);
  vi.spyOn(URL, "createObjectURL").mockImplementation((photo) => {
    shown.set(`blob:${shown.size}`, photo as Blob);
    return `blob:${shown.size - 1}`;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () => act(() => new Promise<void>((resolve) => setImmediate(() => setImmediate(resolve))));

/** The page at the address, as the server sends it. The one with the prices lies `over` the home page when a link there led to it. */
async function show(over = false) {
  seen = visitor;
  const account: Account = visitor === "guest" ? "guest" : { email: visitor, credits, canBuy: true };
  const home = createElement(SpriteMaker, { key: "home", forSale: true, account, credits, left: credits });
  const pages = { "/": [home], "/coins": [createElement(Coins, { key: "coins", account, credits })], "/pricing": [...(over ? [home] : []), createElement(Packs, { key: "packs", account, credits })] };
  await act(async () => root.render(createElement(Fragment, null, createElement(AccountMenu, { key: "menu", account }), ...pages[location.pathname as Shop | "/"])));
}
/** A link of the site leads to another page, and what the tab holds in memory stays. */
async function go(path: Shop | "/") {
  history.replaceState(null, "", path);
  await show(path === "/pricing");
}
/** The browser loads a page, so only the tab's storage is left. */
async function load(address: string) {
  const kept = { ...sessionStorage };
  await act(async () => root?.unmount());
  choosePhoto();
  for (const [key, value] of Object.entries(kept)) sessionStorage.setItem(key, value as string);
  history.replaceState(null, "", address);
  root = createRoot((body = document.createElement("div")));
  await show();
}
async function start(who: string) {
  await act(async () => asked.splice(0).forEach((open) => open(null))); // React counts a transition that never ends in the next order too
  sessionStorage.clear();
  assign.mockClear();
  [visitor, credits] = [who, 0];
  await load("/");
}
const screen = () => vi.mocked(SpriteScreen).mock.lastCall![0];
const choose = (name: string) => act(async () => screen().onPhoto!(new File([name], "me.jpg", { type: "image/jpeg" })));
const photo = () => shown.get(screen().photo ?? "")?.text();
const press = () =>
  act(async () => (location.pathname === "/coins" ? vi.mocked(CoinsView).mock.lastCall![0].onPack(30) : [...body.querySelectorAll("button")].find((key) => key.textContent?.startsWith("30 coins"))!.click()));
async function answer() {
  await act(async () => asked.splice(0).forEach((open) => open("https://checkout.example/c/1")));
  await settle();
}
const signOut = async () => {
  await act(async () => [...body.querySelectorAll("button")].find((key) => key.textContent === "Sign out")!.click());
  visitor = "guest";
  await show(location.pathname === "/pricing");
};
const attempt = () => sessionStorage.getItem("attempt-coins-page");
/** Where app/api/credits/return leads from each page. */
const BACK: Record<string, (shop: Shop) => string> = {
  "backing out": (shop) => shop,
  paid: () => "/coins?coins=added",
  "not confirmed yet": () => `/?coins=wait&attempt=${attempt()}`,
};

const SHOPS: Shop[] = ["/pricing", "/coins"];
const WAYS = SHOPS.flatMap((shop) => ["guest", ADA].flatMap((who) => Object.keys(BACK).map((way) => [shop, who, way] as const)));

test.each(WAYS)("from %s, as %s, %s: the photo is on the machine again and nowhere else", async (shop, who, way) => {
  await start(who);
  await choose("a photo");
  await go(shop);
  await press();
  await answer();
  expect(assign).toHaveBeenCalledOnce();
  expect(sessionStorage.getItem(KEPT)).toMatch(new RegExp(`^${who} data:image/jpeg;base64,`));
  if (way === "paid") credits = 30;
  await load(BACK[way](shop));
  expect(sessionStorage.getItem(KEPT)).toBeNull();
  await go("/");
  expect(await photo()).toBe("a photo");
  expect(fetch.mock.calls.every(([url, { body: sent }]) => url === "/api/credits/stage" && !String(sent).includes("base64"))).toBe(true);
});

const full = () => {
  const storage = sessionStorage;
  const setItem = (key: string, value: string) => {
    if (key === KEPT) throw new DOMException("full", "QuotaExceededError");
    storage.setItem(key, value);
  };
  vi.stubGlobal("sessionStorage", { setItem, getItem: (key: string) => storage.getItem(key), removeItem: (key: string) => storage.removeItem(key) });
};
test.each<[string, Shop, () => void]>(
  SHOPS.flatMap((shop): [string, Shop, () => void][] => [
    ["there is no room for", shop, full],
    ["isn't a photo after all", shop, () => shrink.mockResolvedValueOnce("not-a-photo")],
    ["can't be made smaller", shop, () => shrink.mockRejectedValueOnce(new Error("no canvas"))],
  ]),
)("a photo that %s doesn't stop the purchase on %s", async (_, shop, happens) => {
  await start("guest");
  await choose("a photo");
  await go(shop);
  happens();
  await press();
  await answer();
  expect(assign).toHaveBeenCalledOnce();
  expect(sessionStorage.getItem(KEPT)).toBeNull();
  expect(sessionStorage.getItem("left-coins-page")).not.toBeNull();
});

test.each(SHOPS)("without a photo %s keeps none", async (shop) => {
  await start("guest");
  await go(shop);
  await press();
  await answer();
  expect(assign).toHaveBeenCalledOnce();
  expect(sessionStorage.getItem(KEPT)).toBeNull();
});

const EVENTS = ["to the packs", "home", "a pack", "the checkout's answer", "another photo", "signing out", "the session ends", "back as it was left", ...Object.keys(BACK)] as const;
const LENGTH = 5;

/** Plays one order from the page of packs, with a photo of Ada's chosen. Gives the rule that broke, if one did, and the events that can come next. */
async function play(shop: Shop, order: string[]): Promise<{ rule?: string; next: string[] }> {
  await start(ADA);
  await choose("photo 0");
  await go(shop);
  let latest: string | undefined = "photo 0";
  let away = false; // on the payment page
  let pressed = false; // on a page that is still there
  const possible = (event: string) => {
    const home = location.pathname === "/";
    if (event === "the session ends") return visitor === ADA; // in another tab
    if (event === "to the packs" || event === "another photo") return !away && home;
    if (event === "home") return !away && !home;
    if (event === "a pack") return !away && !home && !asked.length;
    if (event === "the checkout's answer") return !away && asked.length > 0;
    return event === "signing out" ? !away && visitor === ADA : away;
  };
  const broke = (rule: string) => ({ rule, next: [] });
  for (const [place, event] of order.entries()) {
    const at = location.pathname;
    if (event === "to the packs") await go(shop);
    else if (event === "home") {
      pressed = false;
      await go("/");
    }
    else if (event === "a pack") {
      pressed = true;
      await press();
    } else if (event === "the checkout's answer") {
      const before = assign.mock.calls.length;
      await answer();
      away = assign.mock.calls.length > before;
      if (!away && pressed) return broke("the purchase stops");
    } else if (event === "another photo") {
      await choose(`photo ${place + 1}`);
      latest = seen === visitor ? `photo ${place + 1}` : undefined; // it is Ada's as long as the page is
    }
    else if (event === "signing out" || event === "the session ends") {
      if (event === "signing out") await signOut();
      visitor = "guest";
      latest = undefined;
    } else {
      away = false;
      if (event === "back as it was left") {
        await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
        await show(at === "/pricing");
      } else await load(BACK[event](shop));
      if (sessionStorage.getItem(KEPT)) return broke("the photo is still kept after the way back");
    }
    if (visitor === "guest" && event === "signing out" && sessionStorage.getItem(KEPT)) return broke("the photo is still kept after signing out");
  }
  const next = EVENTS.filter(possible);
  if (away) await load(shop);
  await go("/");
  if ((await photo()) !== latest) return broke(latest ? "the photo is gone" : "somebody else sees the photo");
  return !latest && sessionStorage.getItem(KEPT) ? broke("somebody else's tab keeps the photo") : { next };
}

test.each(SHOPS)("no order of five events around a checkout from %s loses the photo or shows it to somebody else", async (shop) => {
  const broken: Record<string, string[]> = {};
  let [played, left] = [0, 0];
  const from = async (order: string[]): Promise<void> => {
    const { rule, next } = await play(shop, order);
    played++;
    left += assign.mock.calls.length;
    if (rule) broken[rule] ??= order;
    if (order.length < LENGTH) for (const event of next) await from([...order, event]);
  };
  await from([]);
  expect(broken).toEqual({});
  // Or the rules held only because nothing happened.
  expect(played).toBeGreaterThan(200);
  expect(left).toBeGreaterThan(100);
});
