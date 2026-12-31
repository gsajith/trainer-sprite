// @vitest-environment happy-dom
// What the pages report about the stages of buying (app/report-stage.ts), for every way back from a checkout. A new place that
// opens a checkout needs its rows here: one per way back, without and with an earlier payment that is still waited for.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { COINS_ADDED, COINS_PAGE, COINS_WAIT } from "@/lib/pack";
import { type Account, AccountMenu } from "./account";
import { Coins } from "./coins/coins";
import { SpriteMaker } from "./sprite-maker";
import { SpriteScreen } from "./sprite-screen";

vi.mock("./machine/coin", async (original) => ({ ...(await original<object>()), drawCoin: () => {} })); // it needs a canvas
vi.mock("@/lib/shrink", async (original) => ({ ...(await original<object>()), shrink: async (file: Blob) => file }));
vi.mock("./sprite-screen", async (original) => ({ ...(await original<object>()), SpriteScreen: vi.fn(() => null) }));
vi.mock("next/navigation", () => {
  const router = { refresh: () => {} };
  return { useRouter: () => router, usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams() };
});
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));
vi.mock("./actions", () => ({ buyPack: async () => "https://checkout.example/c/1" }));

const ADA: Account = { email: "ada@example.com", credits: 0, canBuy: true };
const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
const assign = vi.fn();
let root: Root;
let body: HTMLElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetch);
  vi.spyOn(location, "assign").mockImplementation(assign);
  for (const mock of [fetch, assign]) mock.mockClear();
  sessionStorage.clear();
  body = document.createElement("div");
  root = createRoot(body);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Loads the page at an address, with so many coins there to spend. */
async function load(address: string, account: Account, credits: number) {
  await act(async () => root.unmount());
  history.replaceState(null, "", address);
  root = createRoot(body);
  const page = address.startsWith(COINS_PAGE)
    ? createElement(Coins, { account, credits })
    : createElement(SpriteMaker, { pairs: [], forSale: true, account, credits, usesCredit: credits > 0, left: credits });
  await act(async () => root.render(page));
}

const gone = () => vi.waitFor(() => act(async () => expect(assign).toHaveBeenCalled()));

type Place = { page: string; account: Account; /** Leaves for the checkout of 30 coins. */ leave: () => Promise<void> };
const fromCoinsPage = () => act(async () => [...body.querySelectorAll("button")].find((key) => key.textContent?.startsWith("30 coins"))!.click());
const PLACES = {
  "the pack keys": {
    page: "/",
    account: "guest",
    leave: async () => {
      const screen = () => vi.mocked(SpriteScreen).mock.lastCall![0];
      await act(async () => screen().onBuying!(true, "coin slot"));
      await act(async () => screen().onPack!(30));
    },
  },
  "the coins page": { page: COINS_PAGE, account: "guest", leave: fromCoinsPage },
  // Its link leads to the coins page.
  "the account button": {
    page: COINS_PAGE,
    account: ADA,
    leave: async () => {
      history.replaceState(null, "", "/account"); // the coins page has no link to itself
      await act(async () => root.render(createElement(AccountMenu, { account: ADA })));
      const link = [...body.querySelectorAll("a")].find(({ textContent }) => textContent === "Buy more coins")!;
      await load(link.getAttribute("href")!, ADA, 0);
      await fromCoinsPage();
    },
  },
} satisfies Record<string, Place>;

const WAYS = {
  "the provider's link": (page: string, account: Account) => load(`${page}?${COINS_ADDED}`, account, 30),
  "Back to the page as it was": () => act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }))),
  "Back with a full load": (_page: string, account: Account) => load(location.pathname + location.search, account, 0), // the address it was left at
};

/** Every report so far in words, with the attempts numbered as they came up. */
function reports(attempts: string[]): string[] {
  return fetch.mock.calls.map(([url, init]) => {
    expect(url).toBe("/api/credits/stage");
    const { stage, detail, attempt, pack } = JSON.parse(String(init.body)) as { stage: string; detail: string; attempt: string; pack?: number };
    return `${attempts.indexOf(attempt) + 1}: ${stage} ${detail}${pack ? `, ${pack}` : ""}`;
  });
}

/** The keys come out, and then a pack is pressed. The coins page reports neither: its action notes them. */
const [ONE, TWO] = [1, 2].map((attempt) => [`${attempt}: start coin slot`, `${attempt}: start coin slot, 30`]);

// The coins page calls whoever comes back cancelled, also one who paid. The server keeps "paid" over it (lib/attempts.ts).
test.each<[keyof typeof PLACES, keyof typeof WAYS, "nothing" | "an earlier payment", string[]]>([
  ["the pack keys", "the provider's link", "nothing", ONE],
  ["the pack keys", "Back to the page as it was", "nothing", [...ONE, "1: back cancelled"]],
  ["the pack keys", "Back with a full load", "nothing", [...ONE, "1: back cancelled"]],
  ["the pack keys", "the provider's link", "an earlier payment", [...ONE, ...TWO]],
  ["the pack keys", "Back to the page as it was", "an earlier payment", [...ONE, ...TWO, "2: back cancelled"]],
  ["the pack keys", "Back with a full load", "an earlier payment", [...ONE, ...TWO, "2: back cancelled"]],
  ["the coins page", "the provider's link", "nothing", ["1: back cancelled"]],
  ["the coins page", "Back to the page as it was", "nothing", ["1: back cancelled"]],
  ["the coins page", "Back with a full load", "nothing", ["1: back cancelled"]],
  ["the coins page", "the provider's link", "an earlier payment", ["1: back cancelled", "2: back cancelled"]],
  ["the coins page", "Back to the page as it was", "an earlier payment", ["1: back cancelled", "2: back cancelled"]],
  ["the coins page", "Back with a full load", "an earlier payment", ["1: back cancelled", "2: back cancelled"]],
  ["the account button", "the provider's link", "nothing", ["1: back cancelled"]],
  ["the account button", "Back to the page as it was", "nothing", ["1: back cancelled"]],
  ["the account button", "Back with a full load", "nothing", ["1: back cancelled"]],
  ["the account button", "the provider's link", "an earlier payment", ["1: back cancelled", "2: back cancelled"]],
  ["the account button", "Back to the page as it was", "an earlier payment", ["1: back cancelled", "2: back cancelled"]],
  ["the account button", "Back with a full load", "an earlier payment", ["1: back cancelled", "2: back cancelled"]],
])("from %s, back by %s, with %s waited for", async (from, way, other, wanted) => {
  const { page, account, leave }: Place = PLACES[from];
  const earlier = other !== "nothing";
  const attempts: string[] = [];
  const out = async () => {
    assign.mockClear();
    await leave();
    await gone();
    attempts.push(sessionStorage.getItem(page === "/" ? "attempt-left" : "attempt-coins-page")!);
  };
  await load(page, account, 0);
  if (earlier) {
    await out();
    await load(`${page}?${COINS_WAIT}`, account, 0);
  }
  await out();
  await WAYS[way](page, account);
  expect(new Set(attempts).size).toBe(earlier ? 2 : 1);
  expect(reports(attempts)).toEqual(wanted);
});
