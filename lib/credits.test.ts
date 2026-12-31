import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Stripe from "stripe";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buyPack } from "@/app/actions";
import { GET as comeBack } from "@/app/api/credits/return/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { AccountMenu } from "@/app/account";
import { whoIsHere } from "@/app/who";
import { VISITOR_COOKIE } from "./access";
import { eraseMember } from "./account";
import { canBuy, claimPacks, creditBalance, RECEIPT } from "./credits";
import { guestKey } from "./guest";
import { setQuery } from "./match-store";
import { packOf } from "./pack";
import { SCHEMA } from "./test-schema";

// The real tables and Stripe's own library. Only its network and who is signed in are faked.
let signedIn: { id: string; email: string } | null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => signedIn }));
/** The browser's cookies. What a request sets is kept, with its settings. */
const jar = new Map<string, { value: string; [setting: string]: unknown }>();
let address = "203.0.113.1";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": address }),
  cookies: async () => ({ get: (name: string) => jar.get(name), set: (name: string, value: string, settings: object) => void jar.set(name, { value, ...settings }) }),
}));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void work() })); // the stages of buying, which lib/attempts.test.ts covers
vi.mock("next/navigation", () => ({ usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({}) }));

const SITE = "http://localhost:3000";
const ADA = { id: "ada", email: "ada@example.com" };
const SECRET = "whsec_test";
const PAID = { id: "cs_test_1", object: "checkout.session", payment_status: "paid", client_reference_id: ADA.id, metadata: { site: "trainer-sprite", credits: "10" } };

const UUID = "[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}";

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
/** Stripe reports a refund, or how a dispute ended. The event names the payment, and Stripe knows its checkout. */
const giveMoneyBack = (event: object = {}, options: { type?: string; secret?: string } = {}, checkout: object = {}) => {
  network.mockImplementation(async () => Response.json({ object: "list", data: [{ ...PAID, ...checkout }], has_more: false }));
  return report({ id: "ch_1", object: "charge", payment_intent: "pi_1", metadata: {}, client_reference_id: undefined, ...event }, { type: "charge.refunded", ...options });
};
/** Stripe opens a checkout for a pack, at the price that the page says unless `checkout` has another. */
const sells = (credits: number, checkout: object = {}) =>
  network.mockImplementation(async () => Response.json({ ...PAID, url: "https://checkout.stripe.com/c/1", amount_subtotal: packOf(credits)!.dollars * 100, currency: "usd", ...checkout }));
/** Drawings that hold so many of a pack's credits. */
const spend = (count: number, pack = PAID.id) =>
  db.query("insert into sprite_runs (id, visitor, sprite, credit_from, credit_slot) select gen_random_uuid(), n, 'png', $1, n from generate_series(1, $2::int) n", [pack, count]);
/** The buyer comes back from paying, and Stripe answers what it knows of the checkout. */
const back = async (checkout: object = {}, next = "/match?a=1", id = PAID.id) => {
  network.mockImplementation(async () => Response.json({ ...PAID, ...checkout }));
  const response = await comeBack(new Request(`${SITE}/api/credits/return?session_id=${id}&next=${encodeURIComponent(next)}`, { headers: { "x-forwarded-for": address } }));
  return `${response.status} ${response.headers.get("location")}`;
};
const header = async () => {
  const account = await whoIsHere();
  return account ? renderToStaticMarkup(createElement(AccountMenu, { account })) : "";
};

beforeEach(async () => {
  await db.exec(SCHEMA);
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada@example.com', true), ('bob', '', 'bob@example.com', true)`);
  setQuery(query);
  vi.stubGlobal("fetch", network);
  for (const name of ["TYPESAFE_API_KEY", "DATABASE_URL"]) vi.stubEnv(name, "set");
  jar.clear();
  address = "203.0.113.1";
  jar.set(VISITOR_COOKIE, { value: "this" });
  for (const [name, value] of Object.entries({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_ID: "price_1", STRIPE_PRICE_ID_30: "price_30", STRIPE_PRICE_ID_100: "price_100", STRIPE_WEBHOOK_SECRET: SECRET, BETTER_AUTH_URL: SITE }))
    vi.stubEnv(name, value);
  signedIn = ADA;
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
  expect(await back({ payment_status: "unpaid" }, "/")).toBe("303 /?coins=wait"); // or the page would take it for a cancelled checkout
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
  expect((await db.query("select * from credit_purchases")).rows).toEqual([]);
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
  expect(await back({}, "//evil.example")).toBe("303 /?coins=added");
  network.mockClear();
  expect(await back({}, "/", "")).toBe("303 /");
  signedIn = null;
  expect(await back({ id: "cs_test_2" })).toBe("303 /match?a=1");
  expect(network).not.toHaveBeenCalled();
});

test("the page of packs hears that the coins came, and the home page waits for those that didn't", async () => {
  expect(await back({}, "/coins")).toBe("303 /coins?coins=added");
  expect(await back({ id: "cs_test_2", payment_status: "unpaid" }, "/coins")).toBe("303 /?coins=wait");
});

test("a pack from the page with the prices is thanked for on the page of packs, and backing out leads to the prices again", async () => {
  expect(await back({}, "/pricing")).toBe("303 /coins?coins=added");
  expect(await back({ id: "cs_test_2", payment_status: "unpaid" }, "/pricing")).toBe("303 /?coins=wait");
  expect(await back({}, "/pricing", "")).toBe("303 /pricing");
});

test("the button opens a checkout with Managed Payments that leads back to the same page", async () => {
  sells(10);
  expect(await buyPack("/match?a=1", false)).toBe("https://checkout.stripe.com/c/1");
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
    "metadata[attempt]": expect.stringMatching(UUID),
    integration_identifier: expect.any(String),
    success_url: expect.stringMatching(/&session_id={CHECKOUT_SESSION_ID}$/),
    cancel_url: expect.stringMatching(`^${SITE}/api/credits/return\\?next=%2Fmatch%3Fa%3D1&attempt=${UUID}$`),
  });
  await buyPack("//evil.example", false);
  expect(new URLSearchParams(String(network.mock.calls[1][1]?.body)).get("cancel_url")).toContain("?next=%2F&");
});

test.each([[10, "price_1"], [30, "price_30"], [100, "price_100"]])("a pack of %i is sold at its own price and brings its own number of credits", async (credits, price) => {
  sells(credits);
  await buyPack("/", false, credits);
  const asked = Object.fromEntries(new URLSearchParams(String(network.mock.lastCall![1]?.body)));
  expect(asked).toMatchObject({ "line_items[0][price]": price, "line_items[0][quantity]": "1", "metadata[credits]": String(credits) });
  await report({ metadata: { site: asked["metadata[site]"], credits: asked["metadata[credits]"] } });
  expect(await creditBalance("ada")).toBe(credits);
});

test.each([
  ["another amount", 30, { amount_subtotal: 2000 }],
  ["another currency", 10, { currency: "eur" }],
  ["no amount", 10, { amount_subtotal: null }],
])("a pack isn't sold when Stripe's price isn't the page's, and the log says so: %s", async (_, credits, checkout) => {
  sells(credits, checkout);
  expect(await buyPack("/", false, credits)).toBeNull();
  expect(network).toHaveBeenCalledOnce();
  expect(consoleError.mock.calls).toEqual([[expect.stringMatching(new RegExp(`Stripe asks .* for the pack of ${credits}, `))]]);
});

test("a pack that isn't for sale opens no checkout, whatever the browser asks for", async () => {
  consoleError.mockClear();
  for (const made of [1000, 0, "30", null]) expect(await buyPack("/", false, made as number)).toBeNull();
  expect(network).not.toHaveBeenCalled();
  expect(consoleError).not.toHaveBeenCalled(); // turned away, and not stopped by something that broke
});

/** A guest presses the button. Gives what Stripe was asked for, and leaves the browser its cookie. */
async function guestBuys(): Promise<Record<string, string>> {
  signedIn = null;
  sells(10);
  expect(await buyPack("/", true)).toBe("https://checkout.stripe.com/c/1");
  return Object.fromEntries(new URLSearchParams(String(network.mock.lastCall![1]?.body)));
}
/** What Stripe then says of that checkout, once it is paid. */
const paidBy = (asked: Record<string, string>, id = "cs_test_guest", email = "Ada@Example.com") => ({
  id, client_reference_id: null, customer_details: { email }, metadata: { site: asked["metadata[site]"], credits: asked["metadata[credits]"], browser: asked["metadata[browser]"] },
});
const here = async () => guestKey({ get: (name) => jar.get(name) })!;

test("a guest's checkout names their browser by a hash of its cookie, asks for the address and says on the receipt how to use the coins anywhere", async () => {
  const asked = await guestBuys();
  const cookie = jar.get("coins")!;
  expect(cookie).toMatchObject({ value: expect.stringMatching(/^[\w-]{43}$/), httpOnly: true, sameSite: "lax", path: "/", maxAge: 400 * 24 * 60 * 60 });
  expect(asked["metadata[browser]"]).toBe(createHash("sha256").update(cookie.value).digest("hex"));
  expect(asked["payment_intent_data[description]"]).toBe(RECEIPT);
  expect(Object.keys(asked)).not.toEqual(expect.arrayContaining(["customer_email"]));
  expect(JSON.stringify(asked)).not.toContain(cookie.value);
  expect((await guestBuys())["metadata[browser]"]).toBe(asked["metadata[browser]"]); // a second pack goes to the same browser
});

test("in production the cookie only travels encrypted, and no other subdomain can set it", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_x");
  await guestBuys();
  expect(jar.get("__Host-coins")).toMatchObject({ secure: true, path: "/" });
});

test("a value that the server didn't make is replaced", async () => {
  jar.set("coins", { value: "1" });
  await guestBuys();
  expect(jar.get("coins")!.value).toHaveLength(43);
});

test("a guest's payment counts once, for the browser that opened the checkout, whoever opens the return address", async () => {
  const paid = paidBy(await guestBuys());
  const mine = await here();
  jar.delete("coins");
  await guestBuys(); // another browser
  await Promise.all([back(paid), report(paid), back(paid), report(paid)]);
  expect([await creditBalance(mine), await creditBalance(await here()), await creditBalance("ada")]).toEqual([10, 0, 0]);
});

test("a guest's credits are there on return without any webhook", async () => {
  const paid = paidBy(await guestBuys());
  expect(await back(paid, "/")).toBe("303 /?coins=added");
  expect(await creditBalance(await here())).toBe(10);
});

test("one address asks Stripe at most 40 times an hour for a member too, on the way to its page and back", async () => {
  const url = "https://checkout.stripe.com/x";
  const open = { url, amount_subtotal: 300, currency: "usd" };
  for (let i = 0; i < 20; i++) expect([await back(open), await buyPack("/", false)]).toEqual(["303 /match?a=1", url]);
  network.mockClear();
  expect([await back(open), await buyPack("/", false)]).toEqual(["303 /match?a=1", null]);
  expect(network).not.toHaveBeenCalled();
  address = "203.0.113.2";
  expect(await buyPack("/", false)).toBe(url);
});

test("one address opens at most 40 checkouts an hour as a guest", async () => {
  for (let i = 0; i < 40; i++) await guestBuys();
  network.mockClear();
  expect(await buyPack("/", true)).toBeNull();
  expect(await back(paidBy({}))).toBe("303 /match?a=1"); // asks Stripe too, so it counts too
  expect(network).not.toHaveBeenCalled();
  address = "203.0.113.2";
  await guestBuys();
});

test("a guest whose browser keeps no cookies opens no checkout, because it couldn't hold the coins", async () => {
  await guestBuys();
  network.mockClear();
  jar.delete(VISITOR_COOKIE);
  expect(await buyPack("/", true)).toBeNull();
  expect(network).not.toHaveBeenCalled();
});

test("a member whose sign-in has ended doesn't get a guest's checkout unseen", async () => {
  signedIn = null;
  expect(await buyPack("/", false)).toBeNull();
  expect(network).not.toHaveBeenCalled();
});

test("a refund of a guest's pack takes its unspent credits and forgets the address, before the purchase too", async () => {
  const paid = paidBy(await guestBuys());
  await giveMoneyBack({}, {}, { ...paid, id: "cs_test_early" });
  await report({ ...paid, id: "cs_test_early" });
  await report(paid);
  await spend(4, "cs_test_guest");
  expect(await creditBalance(await here())).toBe(6);
  await giveMoneyBack({}, {}, paid);
  expect(await creditBalance(await here())).toBe(0);
  expect((await db.query("select email from credit_purchases")).rows).toEqual([{ email: null }, { email: null }]);
});

test("a guest's pack that has moved to an account stays there when the payment is reported again, and a refund takes what is left", async () => {
  const paid = paidBy(await guestBuys());
  await report(paid);
  await claimPacks("ada");
  await report(paid);
  await spend(4, "cs_test_guest");
  expect([await creditBalance("ada"), await creditBalance(await here())]).toEqual([6, 0]);
  await giveMoneyBack({}, {}, paid);
  expect(await creditBalance("ada")).toBe(0);
});

test("a guest's payment that is reported again after its account was deleted gives nothing, to the browser or to a new account", async () => {
  const paid = paidBy(await guestBuys());
  await back(paid);
  await claimPacks("ada");
  await eraseMember(ADA);
  await back(paid);
  await report(paid);
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada again', '', 'ada@example.com', true)`);
  await claimPacks("ada again");
  expect([await creditBalance(await here()), await creditBalance("ada"), await creditBalance("ada again")]).toEqual([0, 0, 0]);
});

test("what a guest bought with a test card is worth nothing beside the live key", async () => {
  await report(paidBy(await guestBuys()));
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_x");
  expect(await creditBalance(await here())).toBe(0);
});

// Anybody can pay with a test card, and a credit is a real drawing there, outside the daily cap.
test.each(["sk_test_x", "rk_test_x"])("on the deployed site %s sells nothing, and what a test card bought is worth nothing", async (key) => {
  await report(paidBy(await guestBuys()));
  await report();
  expect([await creditBalance(await here()), await creditBalance("ada")]).toEqual([10, 10]);
  network.mockClear();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("STRIPE_SECRET_KEY", key);
  jar.set("__Host-coins", jar.get("coins")!);
  expect([await creditBalance(await here()), await creditBalance("ada")]).toEqual([0, 0]);
  expect(canBuy()).toBe(false);
  expect(await buyPack("/", true)).toBeNull();
  expect(network).not.toHaveBeenCalled();
  await report({ id: "cs_live_1" });
  expect(await creditBalance("ada")).toBe(10); // paid with real money, so it counts whatever the key is now
});

test("when Stripe refuses, the log gets its reason without its message, which can hold the address", async () => {
  network.mockImplementation(async () =>
    Response.json({ error: { type: "invalid_request_error", code: "email_invalid", message: `Invalid email: ${ADA.email}` } }, { status: 400, headers: { "request-id": "req_1" } }),
  );
  expect(await buyPack("/", false)).toBeNull();
  expect(consoleError.mock.calls).toEqual([["checkout didn't open: StripeInvalidRequestError email_invalid req_1"]]);
});

test("the header shows the balance and leads to the page of packs", async () => {
  expect(await header()).toContain(">0 coins</button>");
  await report();
  expect(await header()).toContain(">10 coins</button>");
  await spend(9);
  expect(await header()).toContain(">1 coin</button>");
  expect(await header()).toMatch(/<a [^>]*href="\/coins"[^>]*>Buy more coins<\/a>/);
  expect(await header()).not.toContain("$"); // the packs are on that page
});

test.each(["STRIPE_SECRET_KEY", "STRIPE_PRICE_ID", "STRIPE_PRICE_ID_30", "STRIPE_PRICE_ID_100", "STRIPE_WEBHOOK_SECRET", "TYPESAFE_API_KEY"])("without %s nothing is for sale", async (name) => {
  vi.stubEnv(name, "");
  expect(canBuy()).toBe(false);
  expect(await header()).toContain("0 coins");
  expect(await header()).not.toContain("Buy more coins");
  expect(await buyPack("/", false)).toBeNull();
  expect(await report()).toBe(name === "STRIPE_SECRET_KEY" || name === "STRIPE_WEBHOOK_SECRET" ? 503 : 200); // a pack already sold still arrives, and its refund too
  expect(await back()).toBe("303 /match?a=1");
  expect(network).not.toHaveBeenCalled();
});

// Both have the checkout from Stripe itself, signed or asked for, so nobody can make one up. Another caller has to as well, and gets a place here.
test("only Stripe's webhook and the buyer's return add a pack", () => {
  const files = ["app", "lib"].flatMap((folder) => readdirSync(folder, { recursive: true, encoding: "utf8" }).map((name) => `${folder}/${name}`));
  const named = (file: string) => readFileSync(file, "utf8").match(/\baddPack\b/g)?.length ?? 0;
  const callers = [...files, "proxy.ts"].filter((file) => /\.tsx?$/.test(file) && !file.includes(".test.") && file !== "lib/credits.ts" && named(file));
  expect(callers.sort()).toEqual(["app/api/credits/return/route.ts", "app/api/stripe/webhook/route.ts"]);
  expect(named("lib/credits.ts")).toBe(1); // where it is made
});

test("without the database the header leaves the balance out", async () => {
  setQuery(async () => Promise.reject(new Error("no answer")));
  expect(await header()).not.toContain("coins</button>");
  expect(consoleError).toHaveBeenCalledWith("credits not shown: no answer from the database");
});

test.each([0, 6])("a refund takes the credits that are left of its pack after %i are spent, and no others, however often it is reported", async (spent) => {
  await report();
  await report({ id: "cs_test_2" });
  await spend(spent);
  expect(await creditBalance("ada")).toBe(20 - spent);
  for (let i = 0; i < 2; i++) {
    expect(await giveMoneyBack()).toBe(200);
    expect(await creditBalance("ada")).toBe(10);
  }
  expect(String(network.mock.calls[0][0])).toBe("https://api.stripe.com/v1/checkout/sessions?payment_intent=pi_1");
  await report(); // the purchase, reported once more
  expect(await creditBalance("ada")).toBe(10);
  await db.query("update sprite_runs set credit_slot = null, problem = 'failed', sprite = null"); // a drawing that held one fails after the refund
  expect(await creditBalance("ada")).toBe(10);
});

test("a refund that arrives before its purchase still counts", async () => {
  await giveMoneyBack();
  await report();
  expect(await creditBalance("ada")).toBe(0);
});

test("only a lost dispute takes credits back", async () => {
  await report();
  for (const status of ["won", "warning_closed"]) expect(await giveMoneyBack({ object: "dispute", status }, { type: "charge.dispute.closed" })).toBe(200);
  expect(network).not.toHaveBeenCalled();
  expect(await creditBalance("ada")).toBe(10);
  await giveMoneyBack({ object: "dispute", status: "lost" }, { type: "charge.dispute.closed" });
  expect(await creditBalance("ada")).toBe(0);
});

test("a refund that is forged, of another site or of no checkout changes nothing", async () => {
  await report();
  expect(await giveMoneyBack({}, { secret: "whsec_other" })).toBe(400);
  expect(await giveMoneyBack({ payment_intent: null })).toBe(200);
  expect(network).not.toHaveBeenCalled();
  expect(await giveMoneyBack({}, {}, { metadata: { site: "another" } })).toBe(200);
  expect(await creditBalance("ada")).toBe(10);
});

test("when Stripe doesn't say which checkout was refunded, it has to report the refund again", async () => {
  await report();
  network.mockImplementation(async () => Response.json({ error: { type: "api_error" } }, { status: 500 }));
  expect(await report({ payment_intent: "pi_1" }, { type: "charge.refunded" })).toBe(500);
  expect(await giveMoneyBack()).toBe(200);
  expect(await creditBalance("ada")).toBe(0);
});

test("what a test card bought is worth nothing once the server has the live key", async () => {
  await report();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_live_x");
  expect(await creditBalance("ada")).toBe(0);
  await report({ id: "cs_live_1" });
  expect(await creditBalance("ada")).toBe(10);
});
