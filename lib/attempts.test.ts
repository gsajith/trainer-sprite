import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { buyPack } from "@/app/actions";
import { GET as comeBack } from "@/app/api/credits/return/route";
import { POST as report } from "@/app/api/credits/stage/route";
import { POST as webhook } from "@/app/api/stripe/webhook/route";
import { VISITOR_COOKIE, visitorKey } from "./access";
import { type Begin, counts, note, NOTES, noteSignIn, STAGES } from "./attempts";
import { CHECKOUTS, creditBalance } from "./credits";
import { guestKey } from "./guest";
import { setQuery } from "./match-store";
import { packOf } from "./pack";
import { SCHEMA } from "./test-schema";

// The real tables, actions and routes. Only Stripe's network and who is signed in are faked.
let signedIn: { id: string; email: string } | null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => signedIn }));
const jar = new Map<string, { value: string }>();
let address = "203.0.113.1";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": address }),
  cookies: async () => ({ get: (name: string) => jar.get(name), set: (name: string, value: string) => void jar.set(name, { value }) }),
}));
/** What runs once the reply is out. */
const behind: Promise<void>[] = [];
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void behind.push(work()) }));
const settled = () => Promise.all(behind.splice(0));

const SITE = "http://localhost:3000";
const ADA = { id: "ada", email: "ada@example.com" };
const SECRET = "whsec_test";
const PAGE = "https://checkout.stripe.com/c/1";

const db = new PGlite();
const query = async (text: string, values: unknown[]) => (await db.query<Record<string, unknown>>(text, values)).rows;
/** The database, in which every note of a stage goes this way instead. */
const notesInstead = (way: () => Promise<never>) => setQuery((text, values) => (text.includes("into checkout_events") ? way() : query(text, values)));
const network = vi.fn<typeof fetch>();
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

/** The checkouts that Stripe has. */
const checkouts = new Map<string, object>();
let paid: boolean;

/** Presses a pack and gives the checkout's id. */
async function press(pack: number, begin?: Begin) {
  expect(await buyPack("/", !signedIn, pack, begin)).toBe(PAGE);
  return [...checkouts.keys()].at(-1)!;
}
const pay = (checkout: string) => checkouts.set(checkout, { ...checkouts.get(checkout), payment_status: "paid", customer: "cus_123", customer_details: { email: "Ada@Example.com" } });
/** The page that Stripe sends the buyer to: `success_url` after paying, `cancel_url` after backing out. */
async function goBack(checkout: string, by: "success_url" | "cancel_url") {
  const to = (checkouts.get(checkout) as Record<string, string>)[by].replace("{CHECKOUT_SESSION_ID}", checkout);
  const response = await comeBack(new Request(to, { headers: { "x-forwarded-for": address } }));
  return `${response.status} ${response.headers.get("location")}`;
}
async function hear(checkout: string) {
  const payload = JSON.stringify({ id: "evt_1", object: "event", type: "checkout.session.completed", data: { object: checkouts.get(checkout) } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return (await webhook(new Request(`${SITE}/api/stripe/webhook`, { method: "POST", body: payload, headers: { "stripe-signature": signature } }))).status;
}
/** The browser reports a stage. */
const says = async (body: unknown, headers: Record<string, string> = {}) =>
  (await report(new Request(`${SITE}/api/credits/stage`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { host: "localhost:3000", origin: SITE, "x-forwarded-for": address, ...headers } }))).status;
const begin = (detail: Begin["detail"] = "make key"): Begin => ({ attempt: randomUUID(), detail, photo: true });
const starts = async (detail?: Begin["detail"]) => {
  const started = begin(detail);
  expect(await says({ stage: "start", ...started })).toBe(204);
  await settled(); // nobody presses a pack within a few milliseconds
  return started;
};
/** The newest attempt as the page /counts shows it. */
const newest = async () => {
  await settled();
  return (await counts()).newest[0]?.steps.map(({ stage, detail }) => (detail ? `${stage} ${detail}` : stage));
};
const rows = async () => {
  await settled();
  return query("select * from checkout_events", []);
};

beforeEach(async () => {
  await db.exec(SCHEMA);
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada@example.com', true)`);
  setQuery(query);
  vi.stubGlobal("fetch", network);
  for (const [name, value] of Object.entries({ TYPESAFE_API_KEY: "set", DATABASE_URL: "set", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_ID: "price_1", STRIPE_PRICE_ID_30: "price_30", STRIPE_PRICE_ID_100: "price_100", STRIPE_WEBHOOK_SECRET: SECRET, BETTER_AUTH_URL: SITE }))
    vi.stubEnv(name, value);
  jar.clear();
  jar.set(VISITOR_COOKIE, { value: "this" });
  checkouts.clear();
  address = "203.0.113.1";
  signedIn = null;
  paid = true;
  network.mockReset().mockImplementation(async (url, init) => {
    const id = String(url).split("/sessions/")[1];
    if (id) return paid ? Response.json(checkouts.get(id)) : Response.json({ error: { type: "api_error" } }, { status: 500 });
    const asked = Object.fromEntries(new URLSearchParams(String(init?.body)));
    const metadata = Object.fromEntries(Object.entries(asked).flatMap(([name, value]) => (name.startsWith("metadata[") ? [[name.slice(9, -1), value]] : [])));
    const checkout = {
      id: `cs_test_${checkouts.size + 1}`, object: "checkout.session", url: PAGE, payment_status: "unpaid", currency: "usd", amount_subtotal: packOf(Number(metadata.credits))!.dollars * 100,
      client_reference_id: asked.client_reference_id ?? null, metadata, success_url: asked.success_url, cancel_url: asked.cancel_url,
    };
    checkouts.set(checkout.id, checkout);
    return Response.json(checkout);
  });
  consoleError.mockClear();
});
afterEach(async () => {
  await settled();
  vi.unstubAllEnvs();
});

test.each([["guest", null], ["member", ADA]])("a %s's purchase has each stage once, in order, however often Stripe and the browser report it", async (_, who) => {
  signedIn = who;
  const start = await starts();
  await says({ stage: "start", ...start, pack: 30 });
  const checkout = await press(30, start);
  await settled();
  pay(checkout);
  expect(await goBack(checkout, "success_url")).toBe("303 /?coins=added");
  await hear(checkout);
  await goBack(checkout, "success_url");
  expect(await newest()).toEqual(["start make key", "pack", "checkout opened", "back paid", "confirmed"]);
  expect((await rows()).find(({ stage }) => stage === "pack")).toMatchObject({ attempt: start.attempt, pack: 30, guest: !who });
});

test.each([["with Stripe's own link", true], ["with the browser's Back", false]])("backing out %s ends at the fourth stage", async (_, link) => {
  const start = await starts();
  const checkout = await press(10, start);
  await settled();
  if (link) expect(await goBack(checkout, "cancel_url")).toBe("303 /");
  else await says({ attempt: start.attempt, stage: "back", detail: "cancelled" });
  expect(await newest()).toEqual(["start make key", "pack", "checkout opened", "back cancelled"]);
});

test("a buyer who backs out and then pays after all has paid, and isn't cancelled again", async () => {
  const checkout = await press(10, await starts());
  await settled();
  await goBack(checkout, "cancel_url");
  await settled();
  pay(checkout);
  await hear(checkout);
  await settled();
  await goBack(checkout, "cancel_url");
  expect(await newest()).toEqual(["start make key", "pack", "checkout opened", "back paid", "confirmed"]);
});

test("a payment that Stripe confirms late shows that the buyer had to wait, and how long", async () => {
  const checkout = await press(10, await starts());
  await settled();
  pay(checkout);
  paid = false; // Stripe doesn't answer the return
  expect(await goBack(checkout, "success_url")).toEqual(expect.stringMatching(/^303 \/\?coins=wait&attempt=[-0-9a-f]{36}$/));
  await settled();
  await db.query("update checkout_events set at = at - interval '12 seconds'");
  await hear(checkout);
  expect(await newest()).toEqual(["start make key", "pack", "checkout opened", "back paid", "unconfirmed", "confirmed"]);
  expect((await counts()).counts.find(({ stage }) => stage === "confirmed")).toMatchObject({ wait: "within a minute", week: 1, month: 1, ever: 1 });
  await goBack(checkout, "success_url");
  expect((await rows()).length).toBe(6);
});

test("a return that Stripe can't confirm after its webhook has isn't a wait", async () => {
  const checkout = await press(10, await starts());
  await settled();
  pay(checkout);
  await hear(checkout);
  await settled();
  paid = false;
  await goBack(checkout, "success_url");
  expect(await newest()).not.toContain("unconfirmed");
  expect((await counts()).counts.find(({ stage }) => stage === "confirmed")).toMatchObject({ wait: "at once" });
});

test("the page of packs counts from the press on one, and a member backs out of it too", async () => {
  signedIn = ADA;
  const start: Begin = { attempt: randomUUID(), detail: "coins page" };
  await press(10, start);
  await settled();
  expect(await says({ attempt: start.attempt, stage: "back", detail: "cancelled" })).toBe(204);
  expect(await newest()).toEqual(["start coins page", "pack", "checkout opened", "back cancelled"]);
});

test("a press counts with its start when the browser's own reports are lost, and also when only the action is", async () => {
  await press(10, begin());
  expect(await newest()).toEqual(["start make key", "pack", "checkout opened"]);
  await says({ stage: "start", ...begin("coin slot"), pack: 10 });
  expect(await newest()).toEqual(["start coin slot", "pack"]);
});

test("a checkout that doesn't open is counted, for whatever reason", async () => {
  network.mockImplementation(async () => Response.json({ error: { type: "api_error" } }, { status: 500 }));
  expect(await buyPack("/", true, 10, await starts())).toBeNull();
  expect(await newest()).toEqual(["start make key", "pack", "checkout failed"]);
  vi.stubEnv("STRIPE_PRICE_ID", "");
  expect(await buyPack("/", true, 10, await starts("coin slot"))).toBeNull();
  expect(await newest()).toEqual(["start coin slot", "pack", "checkout failed"]);
});

test.each([["fails", () => Promise.reject(new Error("no answer"))], ["never ends", () => new Promise<never>(() => {})]])("a purchase goes through while every note of a stage %s", async (how, way) => {
  notesInstead(way);
  const checkout = await press(30, begin());
  pay(checkout);
  expect(await hear(checkout)).toBe(200);
  expect(await goBack(checkout, "success_url")).toBe("303 /?coins=added");
  expect(await goBack(checkout, "cancel_url")).toBe("303 /");
  expect(await creditBalance(guestKey({ get: (name) => jar.get(name) })!)).toBe(30);
  if (how === "fails") {
    await settled();
    expect(new Set(consoleError.mock.calls.map(String))).toEqual(new Set(["stage of a purchase not counted: no answer from the database or Stripe"]));
  } else behind.length = 0;
});

test("no row has an email, a photo or an id of Stripe's after a whole purchase", async () => {
  signedIn = ADA;
  const { attempt } = begin();
  const more = { email: ADA.email, customer: "cus_123", photo: "data:image/jpeg;base64,YQ==" };
  await says({ attempt, stage: "start", detail: "make key", pack: 30, ...more });
  await settled();
  await says({ attempt, stage: "back", detail: "cancelled", ...more });
  const checkout = await press(30, { attempt, detail: "make key", ...more } as unknown as Begin);
  pay(checkout);
  await goBack(checkout, "success_url");
  await hear(checkout);
  const found = await rows();
  expect(found.length).toBeGreaterThan(4);
  // What is there, column by column, so that a new one has to be thought about here.
  for (const { attempt: number, stage, detail, photo, pack, guest, at, ...others } of found) {
    expect(others).toEqual({});
    expect(number).toBe(attempt);
    expect(STAGES).toContain(stage);
    expect(detail).toMatch(/^[a-z ]*$/);
    expect([true, false, null]).toContain(photo);
    expect([true, false, null]).toContain(guest);
    expect([30, null]).toContain(pack);
    expect(at).toBeInstanceOf(Date);
  }
  expect(JSON.stringify(found).replaceAll(attempt, "")).not.toMatch(/@|cus_|cs_test|data:|ada/i);
});

test.each(["ada@example.com", "cus_123", "data:image/jpeg;base64,YQ==", "photo.jpg"])("the database refuses %s as a stage or as its detail", async (text) => {
  const add = (stage: string, detail: string) => db.query("insert into checkout_events (attempt, stage, detail) values ($1, $2, $3)", [randomUUID(), stage, detail]);
  await add("start", "again");
  await expect(add("start", text)).rejects.toThrow("checkout_events_words");
  await expect(add(text, "")).rejects.toThrow("checkout_events_words");
});

test("a browser can't say that it paid, and nothing about an attempt that didn't get that far", async () => {
  const { attempt } = await starts();
  for (const made of [
    { attempt, stage: "confirmed" }, { attempt, stage: "back", detail: "paid" }, { attempt, stage: "start", detail: "stolen" }, { attempt, stage: "pack", pack: 10 },
    { attempt: "ada@example.com", stage: "start", detail: "again" }, { stage: "start", detail: "again" }, "not json", "null", "[]",
  ])
    expect(await says(made)).toBe(400);
  expect(await says({ attempt, stage: "back", detail: "cancelled" })).toBe(204); // it opened no checkout
  await comeBack(new Request(`${SITE}/api/credits/return?session_id=cs_test_made_up&attempt=${randomUUID()}`));
  note(randomUUID(), [{ stage: "sprite", detail: "made" }], "confirmed");
  expect(await rows()).toMatchObject([{ attempt, stage: "start" }]);
});

test("a report comes from our own page, small, and 200 times an hour at most", async () => {
  const start = { attempt: randomUUID(), stage: "start", detail: "again", photo: false };
  expect(await says(start, { origin: "https://evil.example" })).toBe(403);
  expect(await says("x".repeat(1001))).toBe(413);
  for (let i = 0; i < 200; i++) expect(await says(start)).toBe(204);
  expect(await says(start)).toBe(429);
  address = "203.0.113.2";
  expect(await says(start)).toBe(204);
});

test("whoever may not buy can't start an attempt with the action either", async () => {
  await db.query("insert into match_limits values ($1, now(), $2)", [`${CHECKOUTS.name}:${visitorKey(new Headers({ "x-forwarded-for": address }))}`, CHECKOUTS.most]);
  for (const start of [undefined, begin()]) expect(await buyPack("/", true, 10, start)).toBeNull();
  expect(await rows()).toEqual([]);
});

test("a day's limit for the whole site stops new attempts, from the browser and from the action, but no payment", async () => {
  const checkout = await press(10, await starts());
  await settled();
  await db.query("update match_limits set used = $1 where key = 'stages:everyone'", [NOTES.most]);
  address = "203.0.113.2";
  await starts();
  await press(10);
  pay(checkout);
  await hear(checkout);
  await rows();
  expect((await counts()).newest).toHaveLength(1);
  expect(await newest()).toEqual(["start make key", "pack", "checkout opened", "back paid", "confirmed"]);
});

test("a table from before the page of packs keeps its rows and takes the new start", async () => {
  await db.exec(`
    alter table checkout_events drop constraint checkout_events_words;
    alter table checkout_events add constraint checkout_events_words check ((stage, detail) in (('start', 'account')));
    insert into checkout_events (attempt, stage, detail) values (gen_random_uuid(), 'start', 'account')`);
  await db.exec(readFileSync("db/credits.sql", "utf8"));
  await db.exec("insert into checkout_events (attempt, stage, detail) values (gen_random_uuid(), 'start', 'coins page')");
  expect((await db.query("select detail from checkout_events order by detail")).rows).toEqual([{ detail: "account" }, { detail: "coins page" }]);
  await expect(db.exec("insert into checkout_events (attempt, stage, detail) values (gen_random_uuid(), 'start', 'ada@example.com')")).rejects.toThrow("checkout_events_words");
});

describe("PostHog", () => {
  const KEY = "phc_test";
  const RECORDING = "01a2c034-8e99-7dc0-ade7-11b39de14ae0";
  type Sent = { event: string; timestamp: string; properties: Record<string, unknown> };
  let answer: () => Promise<Response>;
  const batches = () => network.mock.calls.filter(([url]) => String(url) === "https://us.i.posthog.com/batch/");
  /** What PostHog got, in the order of the events' own times. */
  const sent = async () => {
    await settled();
    return batches()
      .flatMap(([, init]) => (JSON.parse(String(init?.body)) as { batch: Sent[] }).batch)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  };
  const names = async () => (await sent()).map(({ event }) => event);

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", KEY);
    answer = async () => Response.json({ status: "Ok" });
    const stripe = network.getMockImplementation()!;
    network.mockImplementation((url, init) => (String(url).startsWith("https://us.i.posthog.com/") ? answer() : stripe(url, init)));
  });

  /** A guest's whole purchase, with everything reported twice. */
  async function purchase() {
    const start = { ...(await starts()), recording: RECORDING };
    await says({ stage: "start", ...start, pack: 30 });
    const checkout = await press(30, start);
    await settled();
    pay(checkout);
    await goBack(checkout, "success_url");
    await settled();
    await hear(checkout);
    await goBack(checkout, "success_url");
    note(start.attempt, [{ stage: "sprite", detail: "made" }], "confirmed");
    noteSignIn([checkout]);
    await settled();
    noteSignIn([checkout]);
    return start.attempt;
  }

  test("gets each stage of a purchase once, in order, under the attempt's number", async () => {
    const attempt = await purchase();
    expect(await names()).toEqual(["start", "pack", "checkout opened", "back paid", "confirmed", "sprite made", "sign-in"]);
    const events = await sent();
    expect(new Set(events.map(({ timestamp }) => timestamp)).size).toBe(events.length); // stages of one moment keep their order
    for (const { properties } of events) expect(properties).toMatchObject({ distinct_id: attempt, $process_person_profile: false, $geoip_disable: true, $ip: "192.0.2.1" });
    expect(events[0].properties).toMatchObject({ detail: "make key", photo: true });
    expect(events[1].properties).toMatchObject({ pack: 30, guest: true, $session_id: RECORDING });
  });

  test("gets nothing but these fields, and no email, photo or id of Stripe's", async () => {
    await purchase();
    const events = await sent();
    const fields = new Set(events.flatMap(({ properties }) => Object.keys(properties)));
    expect([...fields].sort()).toEqual(["$geoip_disable", "$ip", "$process_person_profile", "$session_id", "detail", "distinct_id", "guest", "pack", "photo"]);
    expect(batches()[0][1]?.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.stringify(events)).not.toMatch(/@|cs_test|cus_|pi_|data:|blob:|example\.com/i);
  });

  test("gets the source of the visit with each stage up to the sale, also when only the webhook hears of the payment", async () => {
    const source = { utm_source: "forum", utm_term: "account-1", referring_site: "example.com", landing_path: "/pricing" };
    const start = { ...begin(), source: { ...source, utm_content: "ada@example.com", other: "made-up" } } as Begin;
    await says({ stage: "start", ...start });
    const checkout = await press(30, start);
    await settled();
    pay(checkout);
    await hear(checkout);
    const events = await sent();
    expect(events.map(({ event }) => event)).toEqual(["start", "pack", "checkout opened", "back paid", "confirmed"]);
    const { landing_path, ...from } = source;
    for (const { properties } of events) expect(properties).toMatchObject(from);
    expect(events.map(({ properties }) => properties.landing_path)).toEqual([landing_path, landing_path, landing_path, undefined, undefined]); // Stripe doesn't get the page
    expect([...checkouts.values()].map((one) => JSON.parse((one as { metadata: { source: string } }).metadata.source))).toEqual([from]);
    expect(JSON.stringify(events)).not.toMatch(/ada@|made-up/);
  });

  test("hears of a payment after backing out, and of no stage that didn't count", async () => {
    const start = await starts();
    const checkout = await press(10, start);
    await settled();
    await goBack(checkout, "cancel_url");
    await settled();
    pay(checkout);
    await hear(checkout);
    await settled();
    await goBack(checkout, "cancel_url");
    await says({ stage: "back", detail: "cancelled", attempt: randomUUID() });
    expect(await names()).toEqual(["start", "pack", "checkout opened", "back cancelled", "back paid", "confirmed"]);
  });

  test("gets a purchase from the page of packs too, with its recording and no word about a photo", async () => {
    signedIn = ADA;
    const start: Begin = { attempt: randomUUID(), detail: "coins page", recording: RECORDING };
    const checkout = await press(100, start);
    await settled();
    pay(checkout);
    await goBack(checkout, "success_url");
    expect(await names()).toEqual(["start", "pack", "checkout opened", "back paid", "confirmed"]);
    const { properties } = (await sent())[0];
    expect(properties).toMatchObject({ detail: "coins page", $session_id: RECORDING });
    expect(properties).not.toHaveProperty("photo");
  });

  test.each(["ada@example.com", "x".repeat(36), "3f0c9d1e-5b7a-4c1e-9a53-0d6f1f1f2a11", 7, null])("a recording that is %s isn't passed on", async (recording) => {
    await says({ stage: "start", ...begin(), recording });
    const [event] = await sent();
    expect(event.event).toBe("start");
    expect(event.properties).not.toHaveProperty("$session_id");
  });

  test.each([
    ["no answer", () => Promise.reject(new Error("no answer"))],
    ["a refusal", async () => new Response(null, { status: 500 })],
  ])("%s costs neither the purchase nor our own count, and the key isn't logged", async (_, way) => {
    answer = way;
    const start = await starts();
    const checkout = await press(30, start);
    await settled();
    pay(checkout);
    expect(await goBack(checkout, "success_url")).toBe("303 /?coins=added");
    expect(await newest()).toEqual(["start make key", "pack", "checkout opened", "back paid", "confirmed"]);
    expect(consoleError).toHaveBeenCalledWith("stage of a purchase not sent to PostHog");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(KEY);
  });

  test.each<[string, () => unknown, string]>([
    ["a missing setting", () => vi.stubEnv("STRIPE_PRICE_ID", ""), "settings"],
    ["a browser that keeps no cookies", () => jar.clear(), "no buyer"],
    ["the limit of an address", () => query("insert into match_limits values ($1, now(), $2)", [`${CHECKOUTS.name}:${visitorKey(new Headers({ "x-forwarded-for": address }))}`, CHECKOUTS.most]), "limit"],
    ["no database", () => setQuery(() => Promise.reject(new Error("no answer"))), "database"],
    ["no answer from the payment service", () => network.mockImplementation((url) => (String(url).includes("posthog") ? answer() : Promise.reject(new Error("no answer")))), "payment page"],
  ])("hears that a checkout didn't open for %s, and nothing of the buyer", async (_, given, reason) => {
    await given();
    expect(await buyPack("/", true)).toBeNull();
    expect((await sent()).filter(({ event }) => event === "checkout not opened")).toEqual([
      { event: "checkout not opened", properties: { distinct_id: "server", reason, $process_person_profile: false, $ip: "192.0.2.1", $geoip_disable: true } },
    ]);
  });

  test("without the key nothing is sent and nothing is logged", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "");
    await purchase();
    await settled();
    expect(network.mock.calls.filter(([url]) => String(url).includes("posthog"))).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
