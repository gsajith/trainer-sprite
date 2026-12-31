import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { NextRequest } from "next/server";
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { browserKey, VISITOR_COOKIE, visitorKey } from "@/lib/access";
import { guestCookie, keyOfGuest, newGuestValue } from "@/lib/guest";
import { setQuery } from "@/lib/match-store";
import { deleteOwnSprite, endRun, startRun } from "@/lib/runs";
import { markup } from "@/lib/test-markup";
import { SCHEMA } from "@/lib/test-schema";
import { proxy } from "@/proxy";
import Home from "./page";
import { type Account } from "./account";
import { Lineup } from "./lineup/lineup";
import { Input } from "./machine/input";
import PrivacyPage from "./privacy/page";
import { shown } from "./sprite-maker";
import { SpriteScreen, type State } from "./sprite-screen";
import TermsPage from "./terms/page";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));
let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => signedIn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
// The real ones, which also tell what the screen gave them.
vi.mock("./machine/input", async (original) => ({ ...(await original<object>()), Input: vi.fn((await original<typeof import("./machine/input")>()).Input) }));
vi.mock("./lineup/lineup", async (original) => ({ ...(await original<object>()), Lineup: vi.fn((await original<typeof import("./lineup/lineup")>()).Lineup) }));

const db = new PGlite();
const page = async () => renderToStaticMarkup(await Home());
/** The home page with a chosen photo, which only a browser can have. */
const screen = (state: State, more: Partial<Parameters<typeof SpriteScreen>[0]>) =>
  renderToStaticMarkup(createElement(SpriteScreen, { pairs: [], state, photo: "blob:photo", usesCredit: false, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {}, ...more }));
const BUTTON = /<button type="button"[^>]*>Choose a photo<\/button>/;
/** The buttons in there, each with its label and its press. */
const buttons = (node: ReactNode): [string, () => void][] =>
  Children.toArray(node).flatMap((one) => {
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(one)) return [];
    const { children, onClick } = one.props;
    return one.type === "button" && onClick ? [[String(children), onClick]] : buttons(children);
  });

beforeEach(async () => {
  await db.exec(SCHEMA);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  for (const name of ["TYPESAFE_API_KEY", "DATABASE_URL"]) vi.stubEnv(name, "set");
  vi.stubEnv("SPRITE_FAKE", "1");
  vi.stubEnv("PHOTO_FINGERPRINT_SECRET", "a value for tests, longer than 32 characters");
  jar.set(VISITOR_COOKIE, "this browser");
  signedIn = null;
});
afterEach(() => vi.unstubAllEnvs());

// npm run dev makes these up when they are missing (scripts/dev.mjs). A production site has nothing in their place.
test("in production a visitor without any cookie can start, and without a setting that drawing needs the site stays closed", async () => {
  for (const name of ["AI_GATEWAY_TOKEN", "VERCEL_PROJECT_PRODUCTION_URL"]) vi.stubEnv(name, "set");
  vi.stubEnv("NODE_ENV", "production");
  jar.clear();
  vi.stubEnv("MATCH_ACCESS_CODE", undefined); // the Match tab's alone
  expect(await page()).toMatch(BUTTON);
  for (const name of ["TYPESAFE_API_KEY", "DATABASE_URL", "AI_GATEWAY_TOKEN", "PHOTO_FINGERPRINT_SECRET"]) {
    const value = process.env[name];
    vi.stubEnv(name, undefined);
    expect(await page()).toContain("available yet</h1>");
    vi.stubEnv(name, value);
  }
});

test("the privacy page and the terms are linked beside the upload control, with or without a photo", () => {
  for (const photo of [undefined, "blob:photo"]) expect(screen({ step: "ready" }, { photo })).toMatch(/href="\/privacy".*href="\/terms"/);
});

test.each([["privacy", PrivacyPage], ["terms", TermsPage]])("the %s page names the support address and says coin", async (_, Page) => {
  const html = await markup(createElement(Page));
  expect(html).toContain('href="mailto:support@spritebooth.com"');
  expect(html).toContain("coin");
});

// No company or model names and no mention of AI. The names are those docs/spend-paths.md gives.
const BANNED = /\b(AI|models?|credits?|Google|OpenAI|Azure|TypeSafe|Jev|Resend|Stripe)\b/i;
// Where Google may stand: the way to sign in, and this one sentence of the privacy page.
const ALLOWED = /If you sign in with Google, Google knows that you signed in here\.|sign in with Google/gi;

test.each([
  ["/privacy", () => markup(createElement(PrivacyPage))],
  ["/terms", () => markup(createElement(TermsPage))],
])("%s has no banned word", async (_, html) => {
  const text = (await html()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  expect(text.replace(ALLOWED, "")).not.toMatch(BANNED);
});

/** Starts a drawing in that browser, and ends it unless it is to go on. */
async function made(browser: string, { member, runs = false, daysAgo = 0 }: { member?: string; runs?: boolean; daysAgo?: number } = {}) {
  const run = randomUUID();
  expect(await startRun(run, browserKey(browser), randomUUID(), undefined, member, [])).toBeNull();
  if (!runs) await endRun(run, { sprite: PICTURE, scaled: PICTURE, cost: 0 }, `fingerprint of ${run}`);
  await db.query("update sprite_runs set free_browser = null, started = started - $2 * interval '1 day' where id = $1", [run, daysAgo]);
  return run;
}
const PICTURE = await sharp({ create: { width: 96, height: 136, channels: 3, background: "#875" } }).png().toBuffer();
const box = async () => [...(await page()).matchAll(/href="\/sprite\/([^"]+)"/g)].map(([, run]) => run);
const members = () => db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada', true), ('bob', '', 'bob', true)`);

test("the home page opens ready for a photo, whatever was made before, and says nothing of a drawing that failed", async () => {
  const empty = await page();
  expect(empty).not.toContain("Your sprites");
  const failed = await made("this browser", { runs: true });
  await endRun(failed, { problem: "refused", cost: 0 }, "a fingerprint");
  expect(await page()).toBe(empty);
  const dead = await made("this browser", { runs: true });
  expect(await page()).toMatch(BUTTON);
  expect(await box()).toEqual([dead]);
  await db.query("update sprite_runs set started = now() - interval '7 minutes' where id = $1", [dead]); // its server stopped
  expect(await page()).toBe(empty);
  await db.query("update sprite_runs set free_browser = null");
  await made("this browser");
  expect(await page()).toMatch(BUTTON);
});

test("the box has the newest first, without what was deleted or is past its 30 days", async () => {
  const [first, deleted, old] = [await made("this browser", { daysAgo: 29 }), await made("this browser", { daysAgo: 1 }), await made("this browser")];
  const newest = await made("this browser", { runs: true });
  await db.query("update sprite_runs set started = now() - interval '31 days' where id = $1", [old]); // last, because a start empties what is past its time
  expect(await box()).toEqual([newest, deleted, first]);
  await deleteOwnSprite(deleted, browserKey("this browser"));
  expect(await box()).toEqual([newest, first]);
  expect(await page()).toContain("29 days ago");
});

test("the box's pictures aren't in the page, but their sizes are", async () => {
  const run = await made("this browser");
  const html = await page();
  expect(html).not.toContain(PICTURE.toString("base64").slice(0, 60));
  expect(html).toMatch(new RegExp(`style="--columns:96;--rows:136"[^>]*>.*src="/api/sprite/${run}"`));
});

test("a guest sees what this browser made without an account, and a member that and their own from anywhere, each once", async () => {
  await members();
  const guest = await made("this browser", { daysAgo: 6 });
  const elsewhere = await made("another browser", { daysAgo: 5 });
  const adas = await made("this browser", { member: "ada", daysAgo: 4 });
  const bobs = await made("this browser", { member: "bob", daysAgo: 3 });
  const adasElsewhere = await made("another browser", { member: "ada", runs: true });
  const adasHere = await made("this browser", { member: "ada", runs: true }); // two at once
  expect(await box()).toEqual([guest]);
  signedIn = { id: "ada", email: "ada" };
  expect(await box()).toEqual([adasHere, adasElsewhere, adas, guest]);
  signedIn = { id: "bob", email: "bob" };
  expect(await box()).toEqual([bobs, guest]);
  signedIn = null;
  expect(await box()).toEqual([guest]);
  jar.set(VISITOR_COOKIE, "another browser");
  expect(await box()).toEqual([elsewhere]);
  jar.clear();
  expect(await box()).toEqual([]);
});

test.each([[undefined, "one adult"], [true, "the people you want drawn"]])("with group sprites %s the machine asks for a photo of %s after a refusal", (groups, who) => {
  expect(screen({ step: "error", error: "refused" }, { groups })).toContain(`Try a clear photo of ${who}.`);
});

test("the page still works when the database doesn't answer", async () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  setQuery(async () => {
    throw new Error("a secret address");
  });
  expect(await page()).toMatch(BUTTON);
  expect(consoleError.mock.calls).toEqual([["sprites not shown: no answer from the database"]]);
});

test("a new browser gets a value of its own, and keeps it on later visits", () => {
  const visit = (cookie?: string) => proxy(new NextRequest("http://site/", { headers: cookie ? { cookie } : {} })).cookies.get(VISITOR_COOKIE)!;
  const first = visit();
  expect(first).toMatchObject({ httpOnly: true, sameSite: "lax" });
  expect(first.value).not.toBe(visit().value);
  expect(visit(`${VISITOR_COOKIE}=${first.value}`).value).toBe(first.value);
});

test("a press on a pack brings no new value, so the server sees whether the browser keeps cookies", () => {
  const press = (cookie?: string) => proxy(new NextRequest("http://site/", { method: "POST", headers: cookie ? { cookie } : {} })).cookies.get(VISITOR_COOKIE);
  expect(press()).toBeUndefined();
  expect(press(`${VISITOR_COOKIE}=1`)?.value).toBe("1");
});

test("a visit keeps a guest's credits in the browser for longer, and gives no such cookie to others", () => {
  const visit = (value: string) => proxy(new NextRequest("http://site/", { headers: { cookie: `coins=${value}` } })).cookies.get("coins");
  const value = newGuestValue();
  expect(visit(value)).toMatchObject({ value, httpOnly: true, sameSite: "lax", maxAge: 400 * 24 * 60 * 60 });
  expect(visit("1")).toBeUndefined();
  expect(proxy(new NextRequest("http://site/")).cookies.get("coins")).toBeUndefined();
});

const ADA_BUYS = (credits: number) =>
  `insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada', true); insert into credit_purchases (checkout_session, member_id, credits) values ('cs_live_1', 'ada', ${credits})`;
const useFreeSprite = () => db.query("insert into sprite_runs (id, visitor, sprite, free_for, free_slot) values (gen_random_uuid(), 'x', 'png', $1, 1)", [visitorKey(new Headers())]);
const props = async () => ((await Home()) as ReactElement<{ usesCredit: boolean; left?: number; credits?: number }>).props;

test("a guest's credits show in the browser that bought them, whoever is signed in there", async () => {
  await db.exec(ADA_BUYS(10));
  const value = newGuestValue();
  await db.query("insert into credit_purchases (checkout_session, browser, credits) values ('cs_live_2', $1, 3)", [keyOfGuest(value)]);
  await useFreeSprite();
  jar.set(guestCookie(), value);
  expect(await props()).toMatchObject({ credits: 3, left: 3, usesCredit: true });
  signedIn = { id: "ada", email: "ada" };
  expect(await props()).toMatchObject({ credits: 13, left: 13, usesCredit: true });
  signedIn = null;
  jar.set(guestCookie(), newGuestValue());
  expect(await props()).toMatchObject({ credits: 0, left: 0, usesCredit: false });
});

test("the count is how many sprites the server would let the visitor make now", async () => {
  await db.exec(ADA_BUYS(10));
  const left = async (who: typeof signedIn) => ((signedIn = who), (await props()).left);
  const ada = { id: "ada", email: "ada" };
  expect([await left(null), await left(ada)]).toEqual([1, 11]); // the free one comes first, so it counts too
  vi.stubEnv("DAILY_BUDGET_USD", "0");
  expect([await left(null), await left(ada)]).toEqual([0, 10]);
  vi.stubEnv("DAILY_BUDGET_USD", "2");
  await useFreeSprite();
  expect([await left(null), await left(ada)]).toEqual([0, 10]);
  await db.exec("update credit_purchases set refunded = now()");
  expect(await left(ada)).toBe(0);
});

test("a browser that had its free sprite sees none at a new address, and without a cookie the address alone counts", async () => {
  await db.query("insert into sprite_runs (id, visitor, sprite, free_for, free_slot, free_browser) values (gen_random_uuid(), 'x', 'png', 'another address', 1, $1)", [browserKey("this browser")]);
  expect((await props()).left).toBe(0);
  jar.delete(VISITOR_COOKIE);
  expect((await props()).left).toBe(1);
  await useFreeSprite();
  expect((await props()).left).toBe(0);
});

test("only a member whose free sprite has gone uses a credit", async () => {
  await db.exec(ADA_BUYS(1));
  signedIn = { id: "ada", email: "ada" };
  expect((await props()).usesCredit).toBe(false);
  await useFreeSprite();
  expect((await props()).usesCredit).toBe(true);
  signedIn = null;
  expect((await props()).usesCredit).toBe(false);
});

test("with group sprites on, a member uses a credit once the day's cap has too little left for a large group's free sprite", async () => {
  await db.exec(ADA_BUYS(1));
  signedIn = { id: "ada", email: "ada" };
  for (const [setting, cap, uses] of [["1", "0.13", false], ["1", "0.12", true], ["", "0.12", false]] as const) {
    vi.stubEnv("GROUP_SPRITES", setting);
    vi.stubEnv("DAILY_BUDGET_USD", cap);
    expect(await props()).toMatchObject({ usesCredit: uses, left: 2 }); // the free sprite is still there for a smaller photo
  }
});

test.each([[10, true], [1, true], [0, false], [undefined, false]])("with %s left, the machine's key names the coin: %s", (left, names) => {
  const onMake = vi.fn();
  for (const state of [{ step: "ready" }, { step: "error", error: "failed" }] as State[]) {
    expect(screen(state, { left, onMake }).includes("Costs 1 coin")).toBe(names);
    vi.mocked(Input).mock.lastCall![0].main!.press!();
  }
  expect(onMake).toHaveBeenCalledTimes(left === 0 ? 0 : 2); // with none left the press opens the pack keys
});

test.each([true, false])("on the other screens a button that draws names the credit: %s", (usesCredit) => {
  const onMake = vi.fn();
  const member: Account = { email: "ada", credits: 9, canBuy: true };
  const earlier: State = { step: "done", run: "1", sprite: "data:,", scaled: "data:,", chosen: false, saved: false };
  for (const state of [earlier, { step: "ready", earlierFailed: true }] as State[]) {
    screen(state, { usesCredit, left: 9, account: member, onMake });
    const [[label, press]] = buttons(vi.mocked(Lineup).mock.lastCall![0].children).filter(([label]) => /make|try again/i.test(label));
    press();
    expect(label.endsWith(", 1 coin")).toBe(usesCredit);
  }
  expect(onMake).toHaveBeenCalledTimes(2);
});

test("without sprites left the coin slot leads to more, for a guest too, and only where they are for sale", () => {
  const none = (account: Account, more = {}) => screen({ step: "error", error: "free-used" }, { account, left: 0, onBuying: () => {}, ...more });
  const SLOT = /<button type="button" class="[^"]*slot[^"]*">.*0 coins<\/span>.*Need coins\?/;
  for (const account of ["guest", { email: "ada", credits: 0, canBuy: true }] as Account[]) {
    expect(none(account)).toMatch(SLOT);
    expect(none(account)).toContain("You&#x27;ve already used your free sprite.");
    expect(none(account, { forSale: false })).not.toMatch(SLOT);
    expect(none(account, { left: 1 })).not.toMatch(SLOT);
  }
});

test("only a guest hears that the coins stay in this browser, before paying", () => {
  const keys = (account: Account) => screen({ step: "ready" }, { account, left: 0, buying: true });
  expect(keys("guest")).toMatch(/Coins stay in this browser\. <a href="\/sign-in\?next=%2F">Sign in<\/a> to use them everywhere\./);
  expect(keys({ email: "ada", credits: 0, canBuy: true })).not.toContain("this browser");
  expect(keys("guest")).toMatch(/<span class="[^"]*photos[^"]*" aria-hidden="true"><\/span><p/); // its room stays under that line, or the page gets shorter and the machine moves
  for (const account of ["guest", { email: "ada", credits: 0, canBuy: true }] as Account[]) expect(keys(account)).toMatch(/10 coins.*\$3.*30 coins.*\$7.*instead of \$9.*Save \$2.*100 coins.*\$20.*instead of \$30.*Save \$10/);
});

test("a drawing started earlier isn't taken for the chosen photo's, which can still be drawn", () => {
  const member: Account = { email: "ada", credits: 9, canBuy: true };
  expect(screen(shown({ run: "1", state: "running" }, false), { account: member })).toMatch(/Finishing your <a href="\/sprite\/1" target="_blank">earlier sprite<\/a> first\./);
  const done = screen(shown({ run: "1", state: "done", sprite: "data:,", scaled: "data:," }, false), { account: member, usesCredit: true });
  expect(done).not.toContain("blob:photo");
  expect(done).toContain("Make my sprite, 1 coin");
  const failed = screen(shown({ run: "1", state: "failed", error: "refused" }, false), { account: member, usesCredit: true });
  expect(failed).not.toContain("use that photo");
  expect(failed).toContain("blob:photo");
  expect(failed).toContain("Make my sprite, 1 coin");
});
