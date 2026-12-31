// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PACKS } from "@/lib/pack";
import type { Account } from "../account";
import { OutOfCoins } from "../machine/buy";
import { Packs } from "./packs";

const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/pricing", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));
const buyPack = vi.fn<(...asked: unknown[]) => Promise<string | null>>();
vi.mock("../actions", () => ({ buyPack: (...asked: unknown[]) => buyPack(...asked) }));

const ADA: Account = { email: "ada@example.com", credits: 5, canBuy: true };
const assign = vi.fn();
let root: Root;
let body: HTMLElement;
const show = (account: Account) => act(async () => root.render(createElement(Packs, { account, credits: 5 })));
const press = (credits: number) => act(async () => [...body.querySelectorAll("button")].find((one) => one.textContent!.startsWith(`${credits} coins`))!.click());

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
  vi.spyOn(location, "assign").mockImplementation(assign);
  for (const mock of [assign, buyPack, router.refresh]) mock.mockReset();
  buyPack.mockImplementation(async (_page, _guest, credits) => `https://checkout.example/${credits as number}`);
  sessionStorage.clear();
  body = document.createElement("div");
  root = createRoot(body);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each(PACKS.flatMap(({ credits }) => [["guest", credits, "guest" as Account, true], ["member", credits, ADA, false]] as const))("a %s's press on %i coins opens the checkout of that pack, once", async (_, credits, account, guest) => {
  let open: (address: string) => void = () => {};
  buyPack.mockReturnValue(new Promise((resolve) => (open = resolve)));
  await show(account);
  await press(credits);
  expect(body.textContent).toContain("Opening checkout");
  await act(async () => body.querySelectorAll("button").forEach((one) => one.click()));
  await act(async () => open("https://checkout.example/c"));
  expect(buyPack.mock.calls).toEqual([["/pricing", guest, credits, { attempt: expect.any(String), detail: "coins page" }]]);
  expect(assign.mock.calls).toEqual([["https://checkout.example/c"]]);
  expect(JSON.parse(sessionStorage.getItem("left-coins-page")!)).toEqual({ by: guest ? "guest" : "ada@example.com", had: 5 }); // for the thanks on the page of packs
});

test("a checkout that didn't open says so, and the packs can be pressed again", async () => {
  buyPack.mockResolvedValueOnce(null);
  await show("guest");
  await press(30);
  expect(body.querySelector('[role="alert"]')!.textContent).toBe("Checkout didn't open. Try again.");
  await press(30);
  expect(assign.mock.calls).toEqual([["https://checkout.example/30"]]);
});

test("back here without having paid, the note of who left for the checkout is gone", async () => {
  sessionStorage.setItem("left-coins-page", JSON.stringify({ by: "ada@example.com", had: 5 }));
  await show(ADA);
  expect(sessionStorage.length).toBe(0);
});

test("How to use coins leads here", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: () => () => ({ data: [] }), set: () => true }) as never);
  await act(async () => root.render(createElement(OutOfCoins, { wide: true, leaves: false })));
  expect(body.querySelector('a[href="/pricing"]')!.textContent).toMatch(/^How to use coins/);
});
