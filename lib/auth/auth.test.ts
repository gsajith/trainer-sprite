import type { PGlite } from "@electric-sql/pglite";
import { getMigrations } from "better-auth/db/migration";
import { Window } from "happy-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { GET as dailyJob } from "@/app/api/cron/expired-sprites/route";
import { POST as makeSprite } from "@/app/api/sprite/route";
import { openLink } from "@/app/sign-in/link/actions";
import LinkPage from "@/app/sign-in/link/page";
import { ACCESS_COOKIE, accessToken, browserKey, VISITOR_COOKIE, visitorKey } from "@/lib/access";
import { claimPacks, creditBalance } from "@/lib/credits";
import { setQuery } from "@/lib/match-store";
import { startRun } from "@/lib/runs";
import { SCHEMA } from "@/lib/test-schema";
import { auth, memberEmail } from "./auth";
import { sendSignInEmail } from "./email";

// The real config over an in-process Postgres. Only Resend and Google's token address are faked.
const { db, inBackground } = await vi.hoisted(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  return { db: new PGlite() as PGlite, inBackground: [] as Promise<void>[] };
});
vi.mock("@neondatabase/serverless", () => ({
  Pool: class {
    on() {}
    connect = async () => ({ query: (text: string, values: unknown[]) => db.query(text, values), release() {} });
  },
}));
vi.mock("next/server", () => ({ after: (work: () => Promise<void>) => void inBackground.push(work()) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(browser),
  cookies: async () => ({
    get: (name: string) => {
      const sent = new RegExp(`(?:^|; )${name}=([^;]*)`).exec(browser.cookie ?? "")?.[1];
      return sent ? { value: decodeURIComponent(sent) } : name === ACCESS_COOKIE ? { value: accessToken() } : undefined;
    },
  }),
}));

const SITE = "http://localhost:3000";
const ADA = "ada@example.com";
const EMPTY = { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null, password: null };

type Email = { to: string; from: string; reply_to: string; text: string; html: string };
let sent: Email[];
let browser: Record<string, string>; // the headers of whoever opens a link
let resend: () => Response;
const network = vi.fn<typeof fetch>();
const log = vi.spyOn(console, "log").mockImplementation(() => {});
const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

const rows = async (table: string) => (await db.query<Record<string, unknown>>(`select * from ${table}`)).rows;
const linkIn = (text: string) => /http\S+/.exec(text)![0];
const signsIn = (response: Response) => response.headers.getSetCookie().some((cookie) => /session_token=[^;]/.test(cookie));
const cookiesOf = (response: Response) => response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");

const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  POST(new Request(`${SITE}/api/auth${path}`, { method: "POST", headers: { "content-type": "application/json", origin: SITE, ...headers }, body: JSON.stringify(body) }));
const goneTo = (work: Promise<unknown>) => work.then(() => "nowhere", (error: Error) => error.message.replace("redirect to ", ""));
const query = (link: string) => Object.fromEntries(new URL(link).searchParams);
/** The page an emailed link leads to, and the click on its button, which answers with where it went. */
const look = async (link: string) => renderToStaticMarkup(await LinkPage({ params: Promise.resolve({}), searchParams: Promise.resolve(query(link)) }));
const click = (link: string) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(query(link))) form.set(name, value);
  return goneTo(openLink(form));
};
/** What that click does inside, which gives the test the cookies. */
const signIn = (link: string) => auth().api.magicLinkVerify({ query: { token: query(link).token }, headers: new Headers(browser), asResponse: true });
const ask = async (email = ADA, body: object = {}, headers: Record<string, string> = {}) => {
  const response = await post("/sign-in/magic-link", { email, callbackURL: "/match?a=1", ...body }, headers);
  await Promise.all(inBackground);
  return response;
};
/** Asked for in this browser, whatever its cookies are. */
const emailedLink = async (email = ADA) => {
  await ask(email, {}, browser);
  return linkIn(sent.at(-1)!.text);
};

/** Through the redirect to Google and back, as whoever Google says it is. */
async function withGoogle(claims: object = {}, cookie = ""): Promise<Response> {
  const start = await post("/sign-in/social", { provider: "google", callbackURL: "/match?a=1", errorCallbackURL: "/sign-in?error=google" });
  const google = new URL((await start.json()).url);
  expect(google.searchParams.get("redirect_uri")).toBe(`${SITE}/api/auth/callback/google`);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const person = { sub: "google-1", email: ADA, email_verified: true, name: "Ada", picture: "https://pictures.example/ada.png", nonce: google.searchParams.get("nonce"), ...claims };
  network.mockResolvedValueOnce(
    Response.json({ access_token: "secret-access", refresh_token: "secret-refresh", expires_in: 3600, token_type: "Bearer", scope: "openid email", id_token: `${part({ alg: "RS256" })}.${part(person)}.sig` }),
  );
  return GET(new Request(`${SITE}/api/auth/callback/google?code=code&state=${google.searchParams.get("state")}`, { headers: { cookie: [cookiesOf(start), cookie].filter(Boolean).join("; ") } }));
}

beforeEach(async () => {
  await db.exec(SCHEMA);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  for (const [name, value] of Object.entries({
    BETTER_AUTH_SECRET: "a-test-secret-that-is-32-characters-long",
    BETTER_AUTH_URL: SITE,
    DATABASE_URL: "postgres://unused",
    GOOGLE_CLIENT_ID: "client-id",
    GOOGLE_CLIENT_SECRET: "client-secret",
    RESEND_API_KEY: "resend-key",
    EMAIL_FROM: "SpriteBooth <signin@site.example>",
    TYPESAFE_API_KEY: "the-secret-key",
    MATCH_ACCESS_CODE: "open-sesame",
    SPRITE_FAKE: "1",
    PHOTO_FINGERPRINT_SECRET: "a value for tests, longer than 32 characters",
  }))
    vi.stubEnv(name, value);
  sent = [];
  browser = {};
  resend = () => Response.json({ id: "1" });
  inBackground.length = 0;
  network.mockReset().mockImplementation(async (url, init) => {
    expect(String(url)).toBe("https://api.resend.com/emails");
    sent.push(JSON.parse(String(init?.body)));
    return resend();
  });
  vi.stubGlobal("fetch", network);
  for (const spy of [log, warn, consoleError]) spy.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

test("the tables are the ones Better Auth asks for", async () => {
  const { toBeCreated, toBeAdded } = await getMigrations(auth().options);
  expect([toBeCreated, toBeAdded]).toEqual([[], []]);
});

test("the sign-in email says the same in its text and in the site's layout", async () => {
  const link = await emailedLink();
  const expires = "The link expires in 15 minutes.";
  const ignore = "If you didn't ask to sign in, ignore this email. Nobody can sign in without the link.";
  const questions = "Questions? Write to support@spritebooth.com.";
  expect(sent[0].text).toBe(["Sign in to SpriteBooth:", link, expires, ignore, questions].join("\n\n"));
  const page = new (new Window().DOMParser)().parseFromString(sent[0].html, "text/html");
  expect(page.querySelector("img")!.alt).toBe("SpriteBooth");
  expect(page.body.textContent!.replace(/\s+/g, " ").trim()).toBe(
    `Sign in to SpriteBooth ${expires} Sign in Or paste this address into your browser:${link} ${ignore} ${questions}`,
  );
  expect([...page.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([link, link, "mailto:support@spritebooth.com"]);
});

test("an emailed link signs in once and goes back to the page they came from", async () => {
  const link = await emailedLink();
  expect(link).toMatch(`${SITE}/sign-in/link?token=`);
  expect(sent[0]).toMatchObject({ to: ADA, from: "SpriteBooth <signin@site.example>", reply_to: "support@spritebooth.com" });
  expect(sent[0].html).toContain(`href="${link.replaceAll("&", "&amp;")}"`);

  expect(await click(link)).toBe("/match?a=1");
  expect(await rows("sessions")).toHaveLength(1);
  expect(await click(link)).toBe("/sign-in?error=link&next=%2Fmatch%3Fa%3D1");
  expect(await goneTo(look(link))).toBe("/sign-in?error=link&next=%2Fmatch%3Fa%3D1");
  expect(await rows("sessions")).toHaveLength(1);
});

test("opening the link names the account and changes nothing until the click", async () => {
  const link = await emailedLink("Mallory@example.com");
  expect(await look(link)).toContain("This signs you in as <strong>mallory@example.com</strong>.");
  browser = { cookie: cookiesOf(await signIn(await emailedLink())) };
  expect(await look(link)).toContain(`<strong>mallory@example.com</strong>, and out of ${ADA}.`);
  expect(await rows("members")).toMatchObject([{ email: ADA }]);
  expect(await click(link)).toBe("/match?a=1");
});

test("a new sign-in ends the browser's old session and clears the expired ones", async () => {
  const cookie = cookiesOf(await signIn(await emailedLink()));
  await signIn(await emailedLink("another@example.com")); // in another browser, and long ago
  await db.query(`update sessions set "expiresAt" = now() - interval '1 second' where "userId" = (select id from members where email = 'another@example.com')`);
  browser = { cookie };
  await click(await emailedLink("bob@example.com"));
  expect(await memberEmail(new Headers({ cookie }))).toBeNull();
  expect((await db.query("select email from sessions join members on members.id = \"userId\"")).rows).toEqual([{ email: "bob@example.com" }]);
});

test("a link opened twice at the same moment signs in once", async () => {
  const link = await emailedLink();
  await Promise.all([click(link), click(link), click(link)]);
  expect(await rows("sessions")).toHaveLength(1);
});

test("a link works for 15 minutes", async () => {
  const link = await emailedLink();
  const age = (seconds: number) => db.query(`update verifications set "expiresAt" = "expiresAt" - interval '${seconds} seconds'`);
  await age(14 * 60);
  expect(await goneTo(look(link))).not.toMatch("/sign-in?error=link");
  await age(61);
  expect(await goneTo(look(link))).toMatch("/sign-in?error=link");
  expect(await click(link)).toMatch("/sign-in?error=link");
  expect(await rows("sessions")).toEqual([]);
});

test("the daily job deletes expired sessions and verifications, and signs nobody out before their time", async () => {
  const cookie = cookiesOf(await signIn(await emailedLink()));
  await signIn(await emailedLink("another@example.com"));
  await db.query(`update sessions set "expiresAt" = now() - interval '1 second' where "userId" = (select id from members where email = 'another@example.com')`);
  await ask("late@example.com");
  await db.query(`update verifications set "expiresAt" = now() - interval '1 second'`);
  const link = await emailedLink("bob@example.com");

  vi.stubEnv("CRON_SECRET", "the-cron-secret");
  expect((await dailyJob(new Request(SITE, { headers: { authorization: "Bearer the-cron-secret" } }))).status).toBe(200);
  expect((await db.query("select email from sessions join members on members.id = \"userId\"")).rows).toEqual([{ email: ADA }]);
  expect(await memberEmail(new Headers({ cookie }))).toBe(ADA);
  expect((await rows("verifications")).map(({ value }) => JSON.parse(String(value)).email)).toEqual(["bob@example.com"]);
  expect(await click(link)).toBe("/match?a=1");
});

test("signing out ends the session, not only the cookie", async () => {
  const cookie = cookiesOf(await signIn(await emailedLink()));
  expect((await post("/sign-out", {}, { cookie })).status).toBe(200);
  expect(await memberEmail(new Headers({ cookie }))).toBeNull();
});

test.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)"])("no way of signing in leads to %s", async (evil) => {
  expect((await ask(ADA, { callbackURL: evil })).status).toBe(403);
  for (const name of ["callbackURL", "errorCallbackURL"])
    expect((await post("/sign-in/social", { provider: "google", [name]: evil })).status).toBe(403);
  const link = new URL(await emailedLink());
  link.searchParams.set("next", evil);
  expect(await look(String(link))).not.toContain("evil");
  expect(await click(String(link))).toBe("/");
});

test("an address gets 5 emails a day, and the answer to the sixth is the same", async () => {
  const answers = await Promise.all(Array.from({ length: 6 }, () => ask()));
  expect(sent).toHaveLength(5);
  expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([200]));
  expect(new Set(await Promise.all(answers.map((answer) => answer.text()))).size).toBe(1);
  await ask("ADA@example.com");
  expect(sent).toHaveLength(5);
  await ask("bob@example.com");
  expect(sent).toHaveLength(6);
});

test("the answer doesn't wait for the email, so its timing tells nothing", async () => {
  let deliver = () => {};
  network.mockImplementationOnce(() => new Promise((done) => (deliver = () => done(Response.json({})))));
  const response = await post("/sign-in/magic-link", { email: ADA });
  expect(response.status).toBe(200);
  await vi.waitFor(() => expect(network).toHaveBeenCalled());
  deliver();
  await Promise.all(inBackground);
});

/** How many emails count toward the limit for everybody together. */
const counted = async () => (await rows("match_limits")).find(({ key }) => key === "sign-in-email:everyone")?.used ?? 0;

test.each(["development", "production"])("in %s one visitor gets 20 emails a day sent, and everybody together 80", async (mode) => {
  vi.stubEnv("NODE_ENV", mode);
  for (let i = 0; i < 21; i++) await ask(`a${i}@example.com`, {}, { "x-forwarded-for": "203.0.113.1" });
  expect(sent).toHaveLength(20);
  for (let i = 0; i < 61; i++) {
    expect(await counted()).toBe(sent.length);
    await ask(`b${i}@example.com`, {}, { "x-forwarded-for": `198.51.100.${i}` });
  }
  expect(sent).toHaveLength(80);
  expect(await counted()).toBe(80);
});

test("a link that is only printed doesn't count toward the 80, and still comes when they are used up", async () => {
  for (const used of [3, 80]) {
    await db.query("delete from match_limits");
    await db.query("insert into match_limits (key, since, used) values ('sign-in-email:everyone', now(), $1)", [used]);
    vi.stubEnv("RESEND_API_KEY", "");
    log.mockClear();
    for (let i = 0; i < 10; i++) await ask(`delivered+buy-pack-${i}@resend.dev`);
    expect(log.mock.calls.filter(([line]) => String(line).startsWith("sign-in link: "))).toHaveLength(10);
    expect(await counted()).toBe(used);
  }
  expect(network).not.toHaveBeenCalled();
});

// canEmail() already refuses such a request, so this calls what comes after it.
test("in production an email counts even when the key is missing, as before", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("NODE_ENV", "production");
  await sendSignInEmail(ADA, `${SITE}/sign-in/link`, "a visitor");
  expect(await counted()).toBe(1);
});

test.each(["/magic-link/verify", "/link-social", "/update-user", "/get-access-token", "/get-session", "/sign-up/email", "/sign-out/"])(
  "Better Auth's %s isn't there",
  async (path) => {
    expect((await post(path, {})).status).toBe(404);
    expect((await GET(new Request(`${SITE}/api/auth${path}?token=x`))).status).toBe(404);
  },
);

test("a request can't store more than the site's own pages send", async () => {
  for (const field of ["name", "metadata"]) expect((await ask(ADA, { [field]: "x" })).status).toBe(400);
  for (const field of ["additionalData", "idToken", "scopes"]) expect((await post("/sign-in/social", { provider: "google", [field]: {} })).status).toBe(400);
  expect((await ask(ADA, { callbackURL: `/${"x".repeat(5000)}` })).status).toBe(413);
  expect(await rows("verifications")).toEqual([]);
});

test("an email sign-in keeps the address and nothing else about the person", async () => {
  browser = { "x-forwarded-for": "203.0.113.1", "user-agent": "a browser" };
  await ask(ADA, {}, browser);
  const link = linkIn(sent[0].text);
  expect(JSON.stringify(await rows("verifications"))).not.toContain(new URL(link).searchParams.get("token"));
  await click(link);

  expect(await rows("members")).toMatchObject([{ email: ADA, name: "", image: null, emailVerified: true }]);
  expect(await rows("sessions")).toMatchObject([{ ipAddress: null, userAgent: null }]);
  expect(await rows("accounts")).toEqual([]);
  expect(JSON.stringify(await rows("match_limits"))).not.toMatch(/ada@example|203\.0\.113/);
});

test("a Google sign-in keeps the address and Google's id for the account, the second time too", async () => {
  for (const visit of [1, 2]) {
    const response = await withGoogle();
    expect(response.headers.get("location")).toBe("/match?a=1");
    expect(signsIn(response)).toBe(true);
    expect(await rows("members")).toMatchObject([{ email: ADA, name: "", image: null, emailVerified: true }]);
    expect(await rows("accounts")).toMatchObject([{ providerId: "google", accountId: "google-1", ...EMPTY }]);
    expect(await rows("sessions")).toMatchObject(Array(visit).fill({ ipAddress: null, userAgent: null }));
  }
});

test("Google joins the account the email link made", async () => {
  await click(await emailedLink());
  expect(signsIn(await withGoogle())).toBe(true);
  expect(await rows("members")).toHaveLength(1);
  expect(await rows("accounts")).toMatchObject([{ providerId: "google", ...EMPTY }]);
});

test("Google stays out of an existing account when it hasn't checked the address", async () => {
  await click(await emailedLink());
  const response = await withGoogle({ email_verified: false });
  expect(response.headers.get("location")).toBe("/sign-in?error=google&error=account_not_linked");
  expect(signsIn(response)).toBe(false);
  expect(await rows("accounts")).toEqual([]);
});

test("Google makes no account from an address it hasn't checked", async () => {
  const response = await withGoogle({ email_verified: false });
  expect(response.headers.get("location")).toMatch("/sign-in?error=google&error=address_not_checked");
  expect(signsIn(response)).toBe(false);
  expect(await rows("members")).toEqual([]);
});

/** A pack that a guest's browser holds, bought with this address. */
const guestPack = (id: string, email: string) =>
  db.query("insert into credit_purchases (checkout_session, browser, email, credits) values ($1, 'a browser', $2, 10)", [`cs_test_${id}`, email]);

test.each([["the emailed link", async () => void (await click(await emailedLink("ADA@example.com")))], ["Google", async () => void (await withGoogle())]])(
  "signing in with %s moves the unspent credits bought as a guest with that address, once, and no others",
  async (_, signsIn) => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    await guestPack("ada", ADA);
    await guestPack("bob", "bob@example.com");
    await db.query("insert into sprite_runs (id, visitor, sprite, credit_from, credit_slot) values (gen_random_uuid(), 'x', 'png', 'cs_test_ada', 1)");
    await signsIn();
    const [{ id }] = await rows("members");
    expect([await creditBalance(String(id)), await creditBalance("a browser")]).toEqual([9, 10]);
    expect(await rows("credit_purchases")).toMatchObject([{ checkout_session: "cs_test_bob" }, { checkout_session: "cs_test_ada", member_id: id, browser: null, email: null }]);
    await signsIn();
    expect(await creditBalance(String(id))).toBe(9);
  },
);

test("a guest who bought is counted when they sign in, by the attempt that Stripe names, and a sign-in goes on without Stripe", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  const attempt = "00000000-0000-4000-8000-000000000001";
  const resend = network.getMockImplementation()!;
  let stripe = () => Response.json({ id: "cs_test_ada", metadata: { attempt } });
  network.mockImplementation(async (url, init) => (String(url).startsWith("https://api.stripe.com/v1/checkout/sessions/cs_test_") ? stripe() : resend(url, init)));
  const signsIn = async (id: string, email: string) => {
    await guestPack(id, email);
    expect(await click(await emailedLink(email))).toBe("/match?a=1");
    await Promise.all(inBackground);
  };
  await signsIn("ada", ADA);
  expect(await rows("checkout_events")).toMatchObject([{ attempt, stage: "sign-in" }]);
  stripe = () => Response.json({ error: { type: "api_error" } }, { status: 500 });
  await signsIn("bob", "bob@example.com");
  expect(await rows("checkout_events")).toHaveLength(1);
  expect(consoleError).toHaveBeenCalledWith("stage of a purchase not counted: no answer from the database or Stripe");
});

test("a guest's second pack is counted at the sign-in when Stripe doesn't answer for the first", async () => {
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  const attempt = "00000000-0000-4000-8000-000000000002";
  const resend = network.getMockImplementation()!;
  let asked = 0;
  network.mockImplementation(async (url, init) => {
    if (!String(url).startsWith("https://api.stripe.com/v1/checkout/sessions/")) return resend(url, init);
    return asked++ ? Response.json({ id: "cs_test_2", metadata: { attempt } }) : Response.json({ error: { type: "invalid_request_error" } }, { status: 404 });
  });
  await guestPack("one", ADA);
  await guestPack("two", ADA);
  await click(await emailedLink());
  await Promise.all(inBackground);
  expect(asked).toBe(2);
  expect(await rows("checkout_events")).toMatchObject([{ attempt, stage: "sign-in" }]);
});

test("asking for a link, or a Google account whose address wasn't checked, moves nothing", async () => {
  await guestPack("ada", ADA);
  const link = await emailedLink();
  await look(link);
  await withGoogle({ email_verified: false });
  expect(await rows("credit_purchases")).toMatchObject([{ member_id: null, browser: "a browser", email: ADA }]);
  await db.query(`insert into members (id, name, email, "emailVerified") values ('ada', '', $1, false)`, [ADA]);
  await claimPacks("ada");
  expect(await rows("credit_purchases")).toMatchObject([{ member_id: null }]);
});

test("a sign-in goes on when its credits can't be moved, and the next one moves them", async () => {
  await guestPack("ada", ADA);
  const link = await emailedLink();
  setQuery(async () => Promise.reject(new Error(`lost while reading ${ADA}`)));
  expect(await click(link)).toBe("/match?a=1");
  expect(consoleError).toHaveBeenCalledWith("credits bought as a guest not moved: no answer from the database");
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  await click(await emailedLink());
  expect(await rows("credit_purchases")).toMatchObject([{ browser: null }]);
});

/** The sprites and runs of some days ago, by their names, which stand in for the picture. */
async function madeBefore() {
  await db.exec(`insert into members (id, name, email, "emailVerified") values ('bob', '', 'bob@example.com', true)`);
  const add = (name: string, days: number, { browser = "this browser", member = null as string | null, problem = null as string | null, sprite = true } = {}) =>
    db.query(
      `insert into sprite_runs (id, visitor, made_by, problem, sprite, started, kind) values (gen_random_uuid(), $1, $2, $3, $4, now() - $5 * interval '1 day', $6)`,
      [browserKey(browser), member, problem, sprite ? Buffer.from("png") : null, days, name],
    );
  await add("29 days", 29);
  await add("new", 0);
  await add("being made", 0, { sprite: false });
  await add("past its time", 31);
  await add("failed", 0, { sprite: false, problem: "failed" });
  await add("bob's", 40, { member: "bob" });
  await add("another browser's", 1, { browser: "another browser" });
  await db.exec("insert into sprite_runs (id, problem, kind) values (gen_random_uuid(), 'gone', 'deleted')");
}
const owners = async () => Object.fromEntries((await db.query<{ kind: string; email: string | null }>("select kind, email from sprite_runs left join members on members.id = made_by")).rows.map(({ kind, email }) => [kind, email]));
const HERE = `${VISITOR_COOKIE}=this%20browser`;

test.each<[string, () => Promise<void>]>([
  ["the emailed link", async () => ((browser = { cookie: HERE }), void (await click(await emailedLink())))],
  ["Google", async () => void (await withGoogle({}, HERE))],
])("signing in with %s takes over what this browser made as a guest and is still there, and nothing else", async (_, signsIn) => {
  await madeBefore();
  await signsIn();
  const after = { "29 days": ADA, new: ADA, "being made": ADA, "past its time": null, failed: null, "bob's": "bob@example.com", "another browser's": null, deleted: null };
  expect(await owners()).toEqual(after);
  // Two days on, the daily job keeps the one that was 29 days old.
  await db.exec("update sprite_runs set started = started - interval '2 days'");
  vi.stubEnv("CRON_SECRET", "the-cron-secret");
  await dailyJob(new Request(SITE, { headers: { authorization: "Bearer the-cron-secret" } }));
  expect((await db.query<{ kind: string }>("select kind from sprite_runs where sprite is not null order by kind")).rows.map(({ kind }) => kind)).toEqual(["29 days", "another browser's", "bob's", "new"]);
});

test("somebody else who signs in later in the same browser gets none of the sprites it made before", async () => {
  await madeBefore();
  browser = { cookie: HERE };
  await click(await emailedLink());
  const after = await owners();
  await click(await emailedLink("carol@example.com"));
  expect(await owners()).toEqual(after);
});

test("without the browser's cookie a sign-in takes over nothing, and asking for a link or opening it doesn't either", async () => {
  await madeBefore();
  const before = await owners();
  await click(await emailedLink());
  browser = { cookie: HERE };
  await look(await emailedLink());
  expect(await owners()).toEqual(before);
  await withGoogle({ email_verified: false }, HERE);
  expect(await owners()).toEqual(before);
});

test("a link opened in another browser than the one that asked for it signs in there, and moves the sprites of neither", async () => {
  await madeBefore();
  const before = await owners();
  browser = { cookie: `${VISITOR_COOKIE}=another%20browser` };
  const link = await emailedLink();
  const by = (value: string) => link.replace(/&by=[^&]*/, value && `&by=${value}`);
  browser = { cookie: HERE };
  const others = new URL(await emailedLink("carol@example.com")).searchParams.get("by")!; // this browser's, of another link
  await db.query("delete from verifications where value like '%carol%'");
  const asked = [link, by(""), by("this browser"), by(browserKey("this browser")), by(others)];
  expect(new Set(asked).size).toBe(5);
  for (const [i, one] of asked.entries()) {
    if (i) await db.query("insert into verifications select * from kept");
    else await db.query("create table kept as select * from verifications");
    expect(await look(one)).toContain(ADA);
    expect(await click(one)).toBe("/match?a=1");
    expect(await owners()).toEqual(before);
  }
  expect(await rows("sessions")).toHaveLength(5);
});

test("the page that a link opens hands on which browser asked for it", async () => {
  browser = { cookie: HERE };
  const link = await emailedLink();
  expect(await look(link)).toContain(`name="by" value="${new URL(link).searchParams.get("by")}"`);
  expect(link).not.toContain(browserKey("this browser")); // which its sprites are kept under
});

test("a sign-in goes on when its sprites can't be moved, and the next one moves them", async () => {
  await madeBefore();
  browser = { cookie: HERE };
  setQuery(async (text, values) => {
    if (text.includes("made_by")) throw new Error(`lost ${ADA}`);
    return (await db.query<Record<string, unknown>>(text, values)).rows;
  });
  expect(await click(await emailedLink())).toBe("/match?a=1");
  expect(consoleError.mock.calls).toEqual([["sprites made as a guest not moved: no answer from the database"]]);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  await click(await emailedLink());
  expect((await owners())["29 days"]).toBe(ADA);
});

test("signing in gives no second allowance of sprites", async () => {
  const from = { "x-forwarded-for": "203.0.113.1" };
  await startRun("00000000-0000-4000-8000-000000000001", browserKey("this browser"), visitorKey(new Headers(from)));
  browser = { cookie: HERE };
  await click(await emailedLink());
  const cookie = cookiesOf(await signIn(await emailedLink()));
  expect(await rows("sprite_runs")).toMatchObject([{ made_by: expect.any(String), free_slot: 1 }]); // it moved, and still counts
  const body = new Uint8Array(await (await import("sharp")).default({ create: { width: 300, height: 400, channels: 3, background: "#875" } }).jpeg().toBuffer());
  const response = await makeSprite(new Request(`${SITE}/api/sprite`, { method: "POST", body, headers: { ...from, cookie, host: "localhost:3000", origin: SITE, "x-run": "00000000-0000-4000-8000-000000000000" } }));
  expect(await response.json()).toEqual({ error: "free-used" });
});

test("without an email key the link goes to the log, outside production only", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  await ask();
  expect(network).not.toHaveBeenCalled();
  expect(await click(linkIn(String(log.mock.calls[0][0])))).toBe("/match?a=1");

  log.mockClear();
  vi.stubEnv("NODE_ENV", "production");
  expect((await ask()).status).toBe(503);
  expect(log).not.toHaveBeenCalled();
});

test("with a key but no sender nobody is told to wait for an email", async () => {
  vi.stubEnv("EMAIL_FROM", "");
  expect((await ask()).status).toBe(503);
});

test("a failed email is logged without the address or the link", async () => {
  resend = () => Response.json({ statusCode: 422, name: "validation_error", message: `can't send to ${ADA}` }, { status: 422 });
  expect((await ask()).status).toBe(200);
  expect(consoleError.mock.calls).toEqual([["sign-in email failed: Resend answered 422 validation_error"]]);
});

test("analytics hears that a sign-in email wasn't sent and why, and never to whom", async () => {
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
  const heard: string[] = [];
  const mail = network.getMockImplementation()!;
  network.mockImplementation(async (url, init) => (String(url) === "https://us.i.posthog.com/batch/" ? (heard.push(String(init?.body)), Response.json({})) : mail(url, init)));
  const why = async () => {
    await ask();
    while (inBackground.length) await Promise.all(inBackground.splice(0));
    return heard.splice(0).flatMap((body) => (JSON.parse(body) as { batch: object[] }).batch);
  };
  const event = (reason: string) => ({ event: "sign-in email not sent", properties: { distinct_id: "server", reason, $process_person_profile: false, $ip: "192.0.2.1", $geoip_disable: true } });

  expect(await why()).toEqual([]);
  resend = () => Response.json({ statusCode: 422, name: "validation_error", message: `can't send to ${ADA}` }, { status: 422 });
  expect(await why()).toEqual([event("email service")]);
  await db.query("insert into match_limits (key, since, used) values ('sign-in-email:everyone', now(), 80) on conflict (key) do update set used = 80");
  expect(await why()).toEqual([event("site limit")]);
  await db.query("update match_limits set used = 5 where key like 'sign-in-email:%' and key <> 'sign-in-email:everyone'");
  expect(await why()).toEqual([event("own limit")]);
  setQuery(() => Promise.reject(new Error(`lost ${ADA}`)));
  expect(await why()).toEqual([event("database")]);
});

test("without a database everybody is a guest, and the log says so", async () => {
  const cookie = cookiesOf(await signIn(await emailedLink()));
  const broken = vi.spyOn(db, "query").mockRejectedValue(new Error(`lost while reading ${ADA}`));
  expect(await memberEmail(new Headers({ cookie }))).toBeNull();
  broken.mockRestore();
  expect(consoleError).toHaveBeenCalledWith("sign-in: no answer from the database");
  expect(JSON.stringify(consoleError.mock.calls)).not.toContain(ADA);
});

test("an error in the database is logged without the address", async () => {
  const link = await emailedLink();
  const broken = vi.spyOn(db, "query").mockRejectedValue(Object.assign(new Error(`${ADA} already exists`), { code: "23505" }));
  const response = await post("/sign-in/magic-link", { email: ADA });
  expect(await goneTo(look(link))).toBe("/sign-in?error=failed&next=%2Fmatch%3Fa%3D1");
  expect(await click(link)).toBe("/sign-in?error=failed&next=%2Fmatch%3Fa%3D1");
  broken.mockRestore();
  expect(response.status).toBe(500);
  expect(consoleError.mock.calls.filter(([line]) => line === "sign-in failed: 23505")).toHaveLength(3);
  expect(JSON.stringify(consoleError.mock.calls)).not.toContain(ADA);
});

test("a request can't write its own lines into the log", async () => {
  await ask(ADA, { callbackURL: `https://evil.example/\nsign-in: all is well${"x".repeat(1000)}` });
  for (const [line] of consoleError.mock.calls) expect(line).toMatch(/^.{1,250}$/);
  expect(consoleError).toHaveBeenCalled();
});
