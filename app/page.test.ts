import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken, browserKey, VISITOR_COOKIE, visitorKey } from "@/lib/access";
import { setQuery } from "@/lib/match-store";
import { endRun, startRun } from "@/lib/runs";
import { SCHEMA } from "@/lib/test-schema";
import { proxy } from "@/proxy";
import Home from "./page";
import { MoreSprites } from "./sprite-maker";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));
let signedIn: { id: string } | null = null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => signedIn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const db = new PGlite();
const page = async () => renderToStaticMarkup(await Home());
const BUTTON = /<button type="button"[^>]*>Make my sprite<\/button>/;

beforeEach(async () => {
  await db.exec(SCHEMA);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  for (const name of ["TYPESAFE_API_KEY", "MATCH_ACCESS_CODE", "DATABASE_URL"]) vi.stubEnv(name, "set");
  vi.stubEnv("SPRITE_FAKE", "1");
  vi.stubEnv("PHOTO_FINGERPRINT_SECRET", "a value for tests, longer than 32 characters");
  jar.set(ACCESS_COOKIE, accessToken());
  jar.set(VISITOR_COOKIE, "this browser");
  signedIn = null;
});
afterEach(() => vi.unstubAllEnvs());

test("a reload shows the run in progress, then its sprite, then still its sprite", async () => {
  expect(await page()).toMatch(BUTTON);
  const run = randomUUID();
  await startRun(run, browserKey("this browser"), randomUUID());
  expect(await page()).toContain("This takes about half a minute.");
  await endRun(run, { sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost: 0 }, "a fingerprint");
  for (let visit = 0; visit < 2; visit++) expect(await page()).toContain(`src="data:image/png;base64,${btoa("small")}"`);
});

test("a reload after a failure says why", async () => {
  const run = randomUUID();
  await startRun(run, browserKey("this browser"), randomUUID());
  await endRun(run, { problem: "no-person", cost: 0 }, "a fingerprint");
  expect(await page()).toContain("There&#x27;s no person in that photo.");
});

test("another browser sees nothing of it", async () => {
  await startRun(randomUUID(), browserKey("this browser"), randomUUID());
  jar.set(VISITOR_COOKIE, "another browser");
  expect(await page()).toMatch(BUTTON);
});

test("the page still works when the database doesn't answer", async () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  setQuery(async () => {
    throw new Error("a secret address");
  });
  expect(await page()).toMatch(BUTTON);
  expect(consoleError.mock.calls).toEqual([["last run not shown: no answer from the database"]]);
});

test("a new browser gets a value of its own, and keeps it on later visits", () => {
  const visit = (cookie?: string) => proxy(new NextRequest("http://site/", { headers: cookie ? { cookie } : {} })).cookies.get(VISITOR_COOKIE)!;
  const first = visit();
  expect(first).toMatchObject({ httpOnly: true, sameSite: "lax" });
  expect(first.value).not.toBe(visit().value);
  expect(visit(`${VISITOR_COOKIE}=${first.value}`).value).toBe(first.value);
});

test("the button names the credit when the next drawing would use one", async () => {
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada', true); insert into credit_purchases (checkout_session, member_id, credits) values ('cs_live_1', 'ada', 1)`);
  const label = async () => (await page()).match(/Make my sprite[^<]*/)![0];
  signedIn = { id: "ada" };
  expect(await label()).toBe("Make my sprite"); // the free one is left
  vi.stubEnv("DAILY_BUDGET_USD", "0");
  expect(await label()).toBe("Make my sprite, 1 credit");
  vi.stubEnv("DAILY_BUDGET_USD", "2");
  await db.query("insert into sprite_runs (id, visitor, sprite, free_for, free_slot) values (gen_random_uuid(), 'x', 'png', $1, 1)", [visitorKey(new Headers())]);
  expect(await label()).toBe("Make my sprite, 1 credit");
  signedIn = null;
  expect(await label()).toBe("Make my sprite");
  signedIn = { id: "ada" };
  await db.exec("update credit_purchases set refunded = now()");
  expect(await label()).toBe("Make my sprite"); // it would be refused, not paid
});

test("a guest without sprites left sees the price beside the way to sign in, which leads back here", () => {
  const html = renderToStaticMarkup(createElement(MoreSprites, { guest: true }));
  expect(html).toMatch(/10 more sprites cost \$3\. <a [^>]*href="\/sign-in\?next=%2F">Sign in to buy<\/a>/);
  expect(renderToStaticMarkup(createElement(MoreSprites, { guest: false }))).toContain("Buy 10 credits for $3");
});
