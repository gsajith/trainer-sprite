import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import { setQuery } from "@/lib/match-store";
import { PACKS, saved } from "@/lib/pack";
import CoinsPage from "./page";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));
let signedIn: { id: string; email: string } | null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => signedIn }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/coins",
  useSearchParams: () => new URLSearchParams(),
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
}));

const page = async () => renderToStaticMarkup(await CoinsPage());
const SETTINGS = ["DATABASE_URL", "TYPESAFE_API_KEY", "MATCH_ACCESS_CODE", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_ID", "STRIPE_PRICE_ID_30", "STRIPE_PRICE_ID_100"];

beforeEach(() => {
  for (const name of SETTINGS) vi.stubEnv(name, "set");
  setQuery(async () => [{ balance: 7 }]);
  jar.clear();
  jar.set(ACCESS_COOKIE, accessToken());
  signedIn = null;
});
afterEach(() => vi.unstubAllEnvs());

test.each([["a guest", null], ["a member", { id: "ada", email: "ada@example.com" }]])("%s sees a key for every pack, with what it costs and saves", async (_, who) => {
  signedIn = who;
  const keys = [...(await page()).matchAll(/<button[^>]*aria-disabled="false"[^>]*>(?:(?!<\/button>).)*\$.*?<\/button>/g)].map(([key]) => key.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
  expect(keys).toEqual(
    PACKS.map((pack) => {
      const [less, full] = [saved(pack), pack.dollars + saved(pack)];
      return less ? `${pack.credits} coins $${full} $${pack.dollars} instead of $${full} Save $${less}` : `${pack.credits} coins $${pack.dollars}`;
    }),
  );
});

test("only a guest hears that the coins stay in the browser, and signing in leads back here", async () => {
  expect(await page()).toMatch(/stay in this browser.*href="\/sign-in\?next=%2Fcoins"/);
  signedIn = { id: "ada", email: "ada@example.com" };
  expect(await page()).not.toContain("this browser");
});

test("the menu doesn't lead to the page it is on", async () => {
  signedIn = { id: "ada", email: "ada@example.com" };
  const html = await page();
  expect(html).toContain("Sign out");
  expect(html).not.toContain('href="/coins"');
});

test.each([[true], [false]])("it hears whether a free sprite is left: %s", async (free) => {
  signedIn = { id: "ada", email: "ada@example.com" };
  setQuery(async () => [{ balance: 7, free }]);
  expect((await CoinsPage()).props).toMatchObject({ credits: 7, free });
});

test("without an answer about the free sprite the coins still show", async () => {
  signedIn = { id: "ada", email: "ada@example.com" };
  setQuery(async (text) => {
    if (text.includes("free_spend")) throw new Error("no answer");
    return [{ balance: 7 }];
  });
  expect((await CoinsPage()).props).toMatchObject({ credits: 7, free: false });
});

test("no outside service is named", async () => {
  expect(await page()).not.toMatch(/stripe|google|resend/i);
});

test("who can't buy goes to the home page: a guest without access, and everybody while nothing is for sale", async () => {
  jar.clear();
  await expect(page()).rejects.toThrow("redirect to /");
  signedIn = { id: "ada", email: "ada@example.com" };
  expect(await page()).toContain("30 coins"); // a member needs no access code to buy
  vi.stubEnv("STRIPE_PRICE_ID_100", "");
  await expect(page()).rejects.toThrow("redirect to /");
});
