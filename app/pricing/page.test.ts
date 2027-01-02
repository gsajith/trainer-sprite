import { Window } from "happy-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setQuery } from "@/lib/match-store";
import { config } from "@/proxy";

let browser: string | undefined;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === "visitor" && browser ? { value: browser } : undefined) }), headers: async () => new Headers() }));
let signedIn: { id: string; email: string } | null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => signedIn }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/pricing",
  useSearchParams: () => new URLSearchParams(),
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
}));

/** The page and what search engines read of it, with some of the site's numbers changed. */
async function page(pack: object = {}, sprites: object = {}, answer: (text: string) => Promise<object[]> = async () => [{ balance: 7 }]) {
  vi.resetModules();
  vi.doMock("@/lib/pack", async (original) => ({ ...(await original<object>()), ...pack }));
  vi.doMock("@/lib/sprite-api", async (original) => ({ ...(await original<object>()), ...sprites }));
  const { default: PricingPage, metadata } = await import("./page");
  const { setQuery } = await import("@/lib/match-store");
  setQuery(answer as Parameters<typeof setQuery>[0]);
  const html = renderToStaticMarkup(await PricingPage());
  const { document } = new Window();
  document.body.innerHTML = html;
  for (const hidden of document.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  const said = [...document.querySelectorAll("h1, h2, h3, p, button, a")].map((one) => one.innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
  return { html, metadata, said: said.slice(said.indexOf("Pricing")) };
}

beforeEach(() => {
  for (const name of ["DATABASE_URL", "TYPESAFE_API_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_ID", "STRIPE_PRICE_ID_30", "STRIPE_PRICE_ID_100", "STRIPE_PRICE_ID_10", "STRIPE_PRICE_ID_40"]) vi.stubEnv(name, "set");
  setQuery(async () => [{ balance: 7 }]);
  signedIn = null;
  browser = undefined;
});
afterEach(() => {
  vi.doUnmock("@/lib/pack");
  vi.doUnmock("@/lib/sprite-api");
  vi.unstubAllEnvs();
});

/** What the sign, the free machine and the paid one say, in this order. */
const WORDS = [
  "Pricing", "Your first sprite is free.",
  "Free features", "Back",
  "Create", "Your first sprite costs nothing and needs no sign-in.",
  "Save", "Sign in and your sprites stay in your account.",
  "Customize", "Edit your sprite's outline, flip, scale, and background. Add a team of up to 6 Pokémon.",
  "Export", "Download it as an image or a scalable vector graphic.",
  "Claim my free sprite",
  "Paid features",
  "Create more sprites", "1 coin makes 1 new sprite.",
  "Edit your sprite", "Re-render your sprite in a new pose, or with different clothes.",
  "Animate your sprite", "Bring your sprite to life with a looping animation.",
  "Create a trainer card", "Customize and export your official trainer card.",
  "Buy more coins:", "10 coins $3", "30 coins $7 instead of $9 Save $2", "100 coins $20 instead of $30 Save $10",
];

test.each([["a guest", null], ["a member", { id: "ada", email: "ada@example.com" }]])("%s reads the approved words", async (_, who) => {
  signedIn = who;
  const { said, metadata, html } = await page();
  expect(said).toEqual(WORDS);
  expect(html.match(/Coming soon/g)).toHaveLength(3);
  expect(metadata).toEqual({
    title: "SpriteBooth pricing: 1 free sprite, then 1 coin each",
    description: "Your first sprite is free, with no sign-in. Save it, customize it and export it for free. More sprites cost coins, in packs from $3.",
  });
});

test("the words follow the numbers in the code", async () => {
  const PACKS = [{ credits: 10, dollars: 4 }, { credits: 40, dollars: 9 }];
  const { said, metadata } = await page({ PACKS, PACK: PACKS[0], CREDITS_A_SPRITE: 2, saved: ({ credits, dollars }: (typeof PACKS)[number]) => (credits / 10) * 4 - dollars }, { FREE_A_BROWSER: 3 });
  expect(said).toEqual(expect.arrayContaining(["Your first 3 sprites are free.", "Your first 3 sprites cost nothing and need no sign-in.", "2 coins make 1 new sprite.", "10 coins $4", "40 coins $9 instead of $16 Save $7"]));
  expect(metadata).toEqual({
    title: "SpriteBooth pricing: 3 free sprites, then 2 coins each",
    description: "Your first 3 sprites are free, with no sign-in. Save it, customize it and export it for free. More sprites cost coins, in packs from $4.",
  });
});

test("the free sprite can be claimed until this browser has used its own, also when the database doesn't say", async () => {
  const claims = async (rows: (() => object[]) | undefined, visitor = "ada") => {
    browser = visitor;
    const { html } = await page({}, {}, async (text) => (text.includes("free_browser") ? (rows ? rows() : []) : [{ balance: 7 }]));
    return [/<a [^>]*href="\/"[^>]*>Claim my free sprite<\/a>/.test(html), /<button [^>]*aria-disabled="true"[^>]*>Free sprite used<\/button>/.test(html)];
  };
  expect(await claims(() => [{}])).toEqual([false, true]);
  expect(await claims(() => [])).toEqual([true, false]);
  expect(await claims(() => [{}], "")).toEqual([true, false]); // a first visit, without a cookie
  expect(await claims(() => { throw new Error("no answer"); })).toEqual([true, false]);
});

test("while nothing is for sale everybody goes to the home page", async () => {
  vi.stubEnv("STRIPE_PRICE_ID_100", "");
  await expect(page()).rejects.toThrow("redirect to /");
});

test("somebody who comes straight here gets the cookie that a guest needs to buy", () => {
  expect(config.matcher).toContain("/pricing");
});
