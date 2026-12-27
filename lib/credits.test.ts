import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import Stripe from "stripe";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buyPack } from "@/app/actions";
import { GET as comeBack } from "@/app/api/credits/return/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { SiteHeader } from "@/app/site-header";
import { creditBalance } from "./credits";
import { setQuery } from "./match-store";

// The real tables and Stripe's own library. Only its network and who is signed in are faked.
let signedIn: { id: string; email: string } | null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => signedIn }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
let page: string;
vi.mock("next/navigation", () => ({ usePathname: () => page, useSearchParams: () => new URLSearchParams(), useRouter: () => ({}) }));

const SITE = "http://localhost:3000";
const ADA = { id: "ada", email: "ada@example.com" };
const SECRET = "whsec_test";
const PAID = { id: "cs_test_1", object: "checkout.session", payment_status: "paid", client_reference_id: ADA.id, metadata: { site: "trainer-sprite", credits: "10" } };

const db = new PGlite();
const network = vi.fn<typeof fetch>();
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
const query = async (text: string, values: unknown[]) => (await db.query<Record<string, unknown>>(text, values)).rows;

/** Stripe reports a checkout, signed so many seconds ago. */
const report = async (checkout: object = {}, { type = "checkout.session.completed", secret = SECRET, age = 0 } = {}) => {
  const payload = JSON.stringify({ id: "evt_1", object: "event", type, data: { object: { ...PAID, ...checkout } } });
  const timestamp = Math.floor(Date.now() / 1000) - age;
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret, timestamp });
  return (await webhook(new Request(`${SITE}/api/stripe/webhook`, { method: "POST", body: payload, headers: { "stripe-signature": signature } }))).status;
};
/** The buyer comes back from paying, and Stripe answers what it knows of the checkout. */
const back = async (checkout: object = {}, next = "/match?a=1", id = PAID.id) => {
  network.mockImplementation(async () => Response.json({ ...PAID, ...checkout }));
  const response = await comeBack(new Request(`${SITE}/api/credits/return?session_id=${id}&next=${encodeURIComponent(next)}`));
  return `${response.status} ${response.headers.get("location")}`;
};
const header = async () => renderToStaticMarkup(await SiteHeader());

beforeEach(async () => {
  await db.exec(`drop table if exists credit_balances, credit_purchases, sessions, accounts, verifications, members; ${readFileSync("db/auth.sql", "utf8")} ${readFileSync("db/credits.sql", "utf8")}`);
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada@example.com', true), ('bob', '', 'bob@example.com', true)`);
  setQuery(query);
  vi.stubGlobal("fetch", network);
  for (const [name, value] of Object.entries({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_ID: "price_1", STRIPE_WEBHOOK_SECRET: SECRET, BETTER_AUTH_URL: SITE }))
    vi.stubEnv(name, value);
  signedIn = ADA;
  page = "/";
  network.mockReset();
  consoleError.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

test("a paid pack adds ten credits to its member, and a second pack ten more", async () => {
  expect(await report()).toBe(200);
  expect(await creditBalance("ada")).toBe(10);
  await report({ id: "cs_test_2" });
  expect([await creditBalance("ada"), await creditBalance("bob")]).toEqual([20, 0]);
});

test("the credits are there on return without any webhook", async () => {
  expect(await back()).toBe("303 /match?a=1");
  expect(String(network.mock.calls[0][0])).toBe("https://api.stripe.com/v1/checkout/sessions/cs_test_1");
  expect(await creditBalance("ada")).toBe(10);
});

test("one payment counts once, however often the webhook and the return report it", async () => {
  await Promise.all([report(), back(), report(), back(), report({}, { type: "checkout.session.async_payment_succeeded" })]);
  expect(await report()).toBe(200);
  expect(await creditBalance("ada")).toBe(10);
});

test("a webhook with a bad, old or missing signature is refused", async () => {
  expect(await report({}, { secret: "whsec_other" })).toBe(400);
  expect(await report({}, { age: 301 })).toBe(400);
  const unsigned = new Request(`${SITE}/api/stripe/webhook`, { method: "POST", body: JSON.stringify({ type: "checkout.session.completed", data: { object: PAID } }) });
  expect((await webhook(unsigned)).status).toBe(400);
  expect(await creditBalance("ada")).toBe(0);
});

test("a payment that takes days counts once it has gone through", async () => {
  await report({ payment_status: "unpaid" });
  await back({ payment_status: "unpaid" });
  expect(await creditBalance("ada")).toBe(0);
  await report({}, { type: "checkout.session.async_payment_succeeded" });
  expect(await creditBalance("ada")).toBe(10);
});

test("a checkout of another site in the same Stripe account adds nothing", async () => {
  for (const metadata of [{}, null, { site: "another", credits: "50" }]) expect(await report({ metadata })).toBe(200);
  expect(await creditBalance("ada")).toBe(0);
});

test("a payment for a deleted member adds nothing and Stripe doesn't have to retry, and no credits outlive the member", async () => {
  await report();
  await db.query("delete from members where id = 'ada'");
  expect(await report({ id: "cs_test_2" })).toBe(200);
  for (const table of ["credit_balances", "credit_purchases"]) expect((await db.query(`select * from ${table}`)).rows).toEqual([]);
});

test("without the database Stripe has to retry, and then the credits arrive", async () => {
  setQuery(async () => Promise.reject(new Error("no answer")));
  expect(await report()).toBe(500);
  expect(await back()).toBe("303 /match?a=1");
  setQuery(query);
  expect(await report()).toBe(200);
  expect(await creditBalance("ada")).toBe(10);
});

test("the return asks Stripe only for a member and with an id, and never leads off the site", async () => {
  expect(await back({}, "//evil.example")).toBe("303 /");
  network.mockClear();
  expect(await back({}, "/", "")).toBe("303 /");
  signedIn = null;
  expect(await back({ id: "cs_test_2" })).toBe("303 /match?a=1");
  expect(network).not.toHaveBeenCalled();
});

test("the button opens a checkout with Managed Payments that leads back to the same page", async () => {
  network.mockImplementation(async () => Response.json({ ...PAID, url: "https://checkout.stripe.com/c/1" }));
  expect(await buyPack("/match?a=1")).toBe("https://checkout.stripe.com/c/1");
  const [url, init] = network.mock.calls[0];
  expect(String(url)).toBe("https://api.stripe.com/v1/checkout/sessions");
  expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
    mode: "payment",
    "managed_payments[enabled]": "true",
    "line_items[0][price]": "price_1",
    "line_items[0][quantity]": "1",
    client_reference_id: "ada",
    customer_email: "ada@example.com",
    "metadata[site]": "trainer-sprite",
    "metadata[credits]": "10",
    integration_identifier: expect.any(String),
    success_url: `${SITE}/api/credits/return?session_id={CHECKOUT_SESSION_ID}&next=%2Fmatch%3Fa%3D1`,
    cancel_url: `${SITE}/match?a=1`,
  });
  await buyPack("//evil.example");
  expect(new URLSearchParams(String(network.mock.calls[1][1]?.body)).get("cancel_url")).toBe(`${SITE}/`);
});

test("a guest gets no checkout", async () => {
  signedIn = null;
  expect(await buyPack("/")).toBeNull();
  expect(network).not.toHaveBeenCalled();
});

test("when Stripe refuses, the log gets its reason without its message, which can hold the address", async () => {
  network.mockImplementation(async () =>
    Response.json({ error: { type: "invalid_request_error", code: "email_invalid", message: `Invalid email: ${ADA.email}` } }, { status: 400, headers: { "request-id": "req_1" } }),
  );
  expect(await buyPack("/")).toBeNull();
  expect(consoleError.mock.calls).toEqual([["checkout didn't open: StripeInvalidRequestError email_invalid req_1"]]);
});

test("the header shows the balance and the button, but no button on the sign-in pages", async () => {
  expect(await header()).toContain("<span>0 credits</span>");
  await report();
  expect(await header()).toContain("<span>10 credits</span>");
  await db.query("update credit_balances set balance = 1");
  expect(await header()).toContain("<span>1 credit</span>");
  expect(await header()).toContain("Buy 10 credits for $3");
  page = "/sign-in/link";
  expect(await header()).not.toContain("Buy");
});

test.each(["STRIPE_SECRET_KEY", "STRIPE_PRICE_ID", "STRIPE_WEBHOOK_SECRET"])("without %s nothing is for sale", async (name) => {
  vi.stubEnv(name, "");
  expect(await header()).toContain("0 credits");
  expect(await header()).not.toContain("Buy");
  expect(await buyPack("/")).toBeNull();
  expect(await report()).toBe(503);
  expect(await back()).toBe("303 /match?a=1");
  expect(network).not.toHaveBeenCalled();
});

test("without the database the header leaves the balance out", async () => {
  setQuery(async () => Promise.reject(new Error("no answer")));
  expect(await header()).not.toContain("credits</span>");
  expect(consoleError).toHaveBeenCalledWith("credits not shown: no answer from the database");
});
