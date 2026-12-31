// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Account } from "../account";
import { Coins } from "./coins";

const refresh = vi.fn();
const push = vi.fn();
const router = { refresh, push, prefetch: () => {} };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));
const CHECKOUT = "https://checkout.example/c/1";
const buyPack = vi.fn<(...asked: unknown[]) => Promise<string | null>>();
vi.mock("../actions", () => ({ buyPack: (...asked: unknown[]) => buyPack(...asked) }));

/** What the page told the server about the stages of buying. */
const reports = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const ADA: Account = { email: "ada@example.com", credits: 5, canBuy: true };
let root: Root | undefined;
let body: HTMLElement;
const assign = vi.fn();

/** Loads the page at an address, as a browser does on the way back from the checkout. */
async function load(address: string, account: Account, credits?: number, free?: boolean) {
  await leave();
  history.replaceState(null, "", address);
  body = document.createElement("div");
  root = createRoot(body);
  await show(account, credits, free);
}
const show = (account: Account, credits?: number, free?: boolean) => act(async () => root!.render(createElement(Coins, { account, credits, free })));
const leave = () => act(async () => { root?.unmount(); root = undefined; });
const headline = () => body.querySelector("h2")!.textContent;
const strip = () => body.querySelector('[data-machine] :not([hidden]) > [role="alert"]')?.textContent || undefined;
const key = (coins: number) => [...body.querySelectorAll("button")].find((one) => one.textContent?.startsWith(`${coins} coins`))!;
const press = (coins: number) => act(async () => key(coins).click());

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", reports);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: () => () => ({ data: [] }), set: () => true }) as never);
  vi.spyOn(Element.prototype, "animate").mockImplementation(() => ({ cancel: () => {}, finish: () => {} }) as never); // the real one here rejects a promise nobody asked for when it is cancelled, which a browser keeps quiet about
  vi.spyOn(location, "assign").mockImplementation(assign);
  for (const mock of [assign, push, refresh, buyPack, reports]) mock.mockReset();
  buyPack.mockResolvedValue(CHECKOUT);
  reports.mockResolvedValue(new Response(null, { status: 204 }));
  sessionStorage.clear();
});
afterEach(async () => {
  await leave();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each([["guest", "guest" as Account, true, 10], ["guest", "guest" as Account, true, 30], ["member", ADA, false, 100]])("a %s's press opens the checkout of that pack, which leads back here", async (_, account, guest, coins) => {
  await load("/coins", account, 5);
  await press(coins);
  expect(buyPack.mock.calls).toEqual([["/coins", guest, coins, { attempt: expect.any(String), detail: "coins page" }]]);
  expect(assign.mock.calls).toEqual([[CHECKOUT]]);
});

test("while a checkout opens, no other pack can be pressed", async () => {
  let answer: (address: string | null) => void = () => {};
  buyPack.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await load("/coins", ADA, 5);
  await press(30);
  expect(body.textContent).toContain("Opening checkout");
  await press(100);
  expect(buyPack).toHaveBeenCalledOnce();
  await act(async () => answer(CHECKOUT));
  expect(assign).toHaveBeenCalledOnce();
});

test.each([["is refused", () => Promise.resolve(null)], ["gets no answer", () => Promise.reject(new Error("offline"))]])("a checkout that %s says so, and the packs can be pressed again", async (_, answer) => {
  buyPack.mockImplementationOnce(answer);
  await load("/coins", ADA, 5);
  await press(30);
  expect(strip()).toBe("Checkout didn't open. Try again.");
  expect(assign).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalled(); // the sign-in may have ended
  await press(30);
  expect(assign).toHaveBeenCalledOnce();
});

test("back from paying, the page says how many coins came, once", async () => {
  await load("/coins", ADA, 5);
  await press(30);
  await load("/coins?coins=added", ADA, 35);
  expect(headline()).toBe("30 coins added!");
  expect(location.search).toBe("");
  await load("/coins", ADA, 35);
  expect(headline()).toBe("1 coin makes 1 sprite");
});

test("after paying the slot counts up to the coins there are now, and a press leads to the home page", async () => {
  await load("/coins", ADA, 5);
  await press(30);
  await load("/coins?coins=added", ADA, 35);
  const slot = () => [...body.querySelectorAll("button")].find((one) => /\d+ coins$/.test(one.textContent!) && one.querySelector("canvas"))!;
  expect(slot().textContent).toContain("5 coins");
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(slot().textContent).toContain("35 coins");
  await act(async () => slot().click());
  expect(push).not.toHaveBeenCalled(); // the page turns into the home page first
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(push.mock.calls).toEqual([["/"]]);
});

test("coins that come while a policy page lies over are thanked for on the way back", async () => {
  await load("/coins", ADA, 5);
  await press(30);
  await load("/coins?coins=wait", ADA, 5);
  await load("/privacy", ADA, 35);
  expect(headline()).not.toBe("30 coins added!");
  await load("/coins?coins=wait", ADA, 35);
  expect(headline()).toBe("30 coins added!");
  expect(location.search).toBe("");
});

test("the page has one Back key, and it folds away as the page turns into the home page", async () => {
  await load("/coins", ADA, 5);
  await press(30);
  await load("/coins?coins=added", ADA, 35);
  const keys = () => [...body.querySelectorAll<HTMLElement>("a, button")].filter((one) => /\bBack$/.test(one.textContent!));
  expect(keys().map((one) => [one.tagName, one.inert])).toEqual([["A", false]]);
  await act(async () => [...body.querySelectorAll("button")].find((one) => /\d+ coins$/.test(one.textContent!) && one.querySelector("canvas"))!.click());
  expect(keys().map((one) => [one.tagName, one.inert])).toEqual([["A", true]]);
});

test("\"Buy more coins\" on a policy page that lies over doesn't end the wait for a payment, and a fresh visit does", async () => {
  await load("/coins", ADA, 5);
  await press(30);
  await load("/coins?coins=wait", ADA, 5);
  for (const address of ["/privacy", "/coins"]) {
    history.replaceState(null, "", address);
    await show(ADA, 5);
  }
  expect(strip()).toContain("Your coins aren't here yet.");
  expect(location.search).toBe("?coins=wait");
  await load("/coins", ADA, 5);
  expect(strip()).toBeUndefined();
});

test("the slot counts a free sprite that is left, as the home page does, and the packs don't", async () => {
  await load("/coins", "guest", 0);
  await press(30);
  await load("/coins?coins=added", "guest", 30, true);
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(headline()).toBe("30 coins added!");
  expect(body.querySelector("[data-digits]")!.lastElementChild!.textContent).toBe("31 coins");
});

test("before the payment is confirmed it says so and looks again, also after a reload, until the coins are there", async () => {
  await load("/coins", ADA, 5);
  await press(30);
  for (let i = 0; i < 2; i++) {
    await load("/coins?coins=wait", ADA, 5);
    expect(strip()).toContain("Your coins aren't here yet.");
  }
  refresh.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(refresh).toHaveBeenCalledOnce();
  await show(ADA, 35);
  expect([headline(), strip(), location.search]).toEqual(["30 coins added!", undefined, ""]);
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(refresh).toHaveBeenCalledOnce();
});

test("backing out says nothing, and coins that come later some other way aren't called bought", async () => {
  await load("/coins", ADA, 5);
  await press(30);
  await load("/coins", ADA, 5);
  expect([headline(), strip()]).toEqual(["1 coin makes 1 sprite", undefined]);
  await show(ADA, 35);
  expect(headline()).toBe("1 coin makes 1 sprite");
});

test("somebody else who is here after the payment isn't told of coins that they didn't buy", async () => {
  await load("/coins", "guest", 0);
  await press(30);
  await load("/coins?coins=wait", ADA, 5);
  expect([headline(), strip(), location.search]).toEqual(["1 coin makes 1 sprite", undefined, ""]);
});

test("a page that the browser shows as it was left can be used again", async () => {
  await load("/coins", ADA, 5);
  await press(30);
  expect(key(30)).toBeUndefined();
  await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  await press(30);
  expect(buyPack).toHaveBeenCalledTimes(2);
});

test.each([["as it was left", false], ["loaded again", true]])("backing out of a checkout is reported once, by its own number, on the page %s", async (_, again) => {
  await load("/coins", ADA, 5);
  await press(30);
  await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  reports.mockClear();
  await press(10);
  expect(reports).not.toHaveBeenCalled(); // the action notes the start and the press
  const [first, second] = buyPack.mock.calls.map(([, , , begin]) => (begin as { attempt: string }).attempt);
  expect(first).not.toBe(second);
  for (let i = 0; i < 2; i++) {
    if (again) await load("/coins", ADA, 5);
    else await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  }
  expect(reports.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([{ stage: "back", detail: "cancelled", attempt: second }]);
});
