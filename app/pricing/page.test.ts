import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setQuery } from "@/lib/match-store";
import { config } from "@/proxy";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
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
async function page(pack: object = {}, sprites: object = {}) {
  vi.resetModules();
  vi.doMock("@/lib/pack", async (original) => ({ ...(await original<object>()), ...pack }));
  vi.doMock("@/lib/sprite-api", async (original) => ({ ...(await original<object>()), ...sprites }));
  const { default: PricingPage, metadata } = await import("./page");
  const { setQuery } = await import("@/lib/match-store");
  setQuery(async () => [{ balance: 7 }]);
  const html = renderToStaticMarkup(await PricingPage());
  const words = html.slice(html.indexOf("data-text")).replace(/^[^>]*>|<\/div><\/main>.*/g, "");
  return { html, metadata, said: [...words.matchAll(/<(h2|p|button)[^>]*>(.*?)<\/\1>/g)].map(([, , inside]) => inside.replace(/<[^>]+>/g, "")) };
}

beforeEach(() => {
  for (const name of ["DATABASE_URL", "TYPESAFE_API_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_ID", "STRIPE_PRICE_ID_30", "STRIPE_PRICE_ID_100", "STRIPE_PRICE_ID_10", "STRIPE_PRICE_ID_40"]) vi.stubEnv(name, "set");
  setQuery(async () => [{ balance: 7 }]);
  signedIn = null;
});
afterEach(() => {
  vi.doUnmock("@/lib/pack");
  vi.doUnmock("@/lib/sprite-api");
  vi.unstubAllEnvs();
});

test.each([["a guest", null], ["a member", { id: "ada", email: "ada@example.com" }]])("%s reads the approved words", async (_, who) => {
  signedIn = who;
  const { said, metadata, html } = await page();
  expect(said).toEqual([
    "Your first sprite is free. After that, 1 coin makes 1 sprite.",
    "Free", "1 sprite. No sign-in.",
    "Coins", "1 coin makes 1 sprite.",
    "10 coins, $3", "30¢ a sprite",
    "30 coins, $7", "23¢ a sprite",
    "100 coins, $20", "20¢ a sprite",
  ]);
  expect(html).toMatch(/<h2[^>]*><span[^>]*>Pricing<\/span>/);
  expect(metadata).toEqual({
    title: "SpriteBooth pricing: 1 free sprite, then 1 coin each",
    description: "Your first sprite is free, with no sign-in. After that, 1 coin makes 1 sprite. Coins come in packs of 10, 30 and 100, from $3.",
  });
});

test("the words follow the numbers in the code", async () => {
  const PACKS = [{ credits: 10, dollars: 4 }, { credits: 40, dollars: 9 }];
  const { said, metadata } = await page({ PACKS, PACK: PACKS[0], CREDITS_A_SPRITE: 2 }, { FREE_A_BROWSER: 3 });
  expect(said).toEqual([
    "Your first 3 sprites are free. After that, 2 coins make 1 sprite.",
    "Free", "3 sprites. No sign-in.",
    "Coins", "2 coins make 1 sprite.",
    "10 coins, $4", "80¢ a sprite",
    "40 coins, $9", "45¢ a sprite",
  ]);
  expect(metadata).toEqual({
    title: "SpriteBooth pricing: 3 free sprites, then 2 coins each",
    description: "Your first 3 sprites are free, with no sign-in. After that, 2 coins make 1 sprite. Coins come in packs of 10 and 40, from $4.",
  });
});

test("while nothing is for sale everybody goes to the home page", async () => {
  vi.stubEnv("STRIPE_PRICE_ID_100", "");
  await expect(page()).rejects.toThrow("redirect to /");
});

test("somebody who comes straight here gets the cookie that a guest needs to buy", () => {
  expect(config.matcher).toContain("/pricing");
});
