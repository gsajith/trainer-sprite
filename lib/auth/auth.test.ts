import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { getMigrations } from "better-auth/db/migration";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { POST as makeSprite } from "@/app/api/sprite/route";
import { ACCESS_COOKIE, accessToken, visitorKey } from "@/lib/access";
import { setQuery, take } from "@/lib/match-store";
import { auth, memberEmail } from "./auth";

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
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => ({ value: name === ACCESS_COOKIE ? accessToken() : undefined }) }) }));

const SITE = "http://localhost:3000";
const ADA = "ada@example.com";
const PAGE_LOAD = { "sec-fetch-dest": "document", accept: "text/html,*/*;q=0.8" };
const EMPTY = { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null, password: null };

type Email = { to: string; from: string; reply_to: string; text: string; html: string };
let sent: Email[];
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
const open = (url: string, headers: Record<string, string> = PAGE_LOAD) => GET(new Request(url, { headers }));
const ask = async (email = ADA, body: object = {}, headers: Record<string, string> = {}) => {
  const response = await post("/sign-in/magic-link", { email, callbackURL: "/match?a=1", errorCallbackURL: "/sign-in?error=link", ...body }, headers);
  await Promise.all(inBackground);
  return response;
};
const emailedLink = async (email = ADA) => {
  await ask(email);
  return linkIn(sent.at(-1)!.text);
};

/** Through the redirect to Google and back, as whoever Google says it is. */
async function withGoogle(claims: object = {}): Promise<Response> {
  const start = await post("/sign-in/social", { provider: "google", callbackURL: "/match?a=1", errorCallbackURL: "/sign-in?error=google" });
  const google = new URL((await start.json()).url);
  expect(google.searchParams.get("redirect_uri")).toBe(`${SITE}/api/auth/callback/google`);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const person = { sub: "google-1", email: ADA, email_verified: true, name: "Ada", picture: "https://pictures.example/ada.png", nonce: google.searchParams.get("nonce"), ...claims };
  network.mockResolvedValueOnce(
    Response.json({ access_token: "secret-access", refresh_token: "secret-refresh", expires_in: 3600, token_type: "Bearer", scope: "openid email", id_token: `${part({ alg: "RS256" })}.${part(person)}.sig` }),
  );
  return open(`${SITE}/api/auth/callback/google?code=code&state=${google.searchParams.get("state")}`, { ...PAGE_LOAD, cookie: cookiesOf(start) });
}

beforeEach(async () => {
  await db.exec(`drop table if exists match_limits, sessions, accounts, verifications, members; ${readFileSync("db/match.sql", "utf8")} ${readFileSync("db/auth.sql", "utf8")}`);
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
  }))
    vi.stubEnv(name, value);
  sent = [];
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

test("an emailed link signs in once and goes back to the page they came from", async () => {
  const link = await emailedLink();
  expect(sent[0]).toMatchObject({ to: ADA, from: "SpriteBooth <signin@site.example>", reply_to: "support@spritebooth.com" });
  expect(sent[0].html).toContain(`href="${link.replaceAll("&", "&amp;")}"`);

  const first = await open(link);
  expect(first.headers.get("location")).toBe(`${SITE}/match?a=1`);
  expect(signsIn(first)).toBe(true);
  expect(await memberEmail(new Headers({ cookie: cookiesOf(first) }))).toBe(ADA);

  const second = await open(link);
  expect(second.headers.get("location")).toBe(`${SITE}/sign-in?error=INVALID_TOKEN`);
  expect(signsIn(second)).toBe(false);
});

test("a link opened twice at the same moment signs in once", async () => {
  const link = await emailedLink();
  const opened = await Promise.all([open(link), open(link), open(link)]);
  expect(opened.filter(signsIn)).toHaveLength(1);
});

test("a link stops working after 5 minutes", async () => {
  const link = await emailedLink();
  await db.query(`update verifications set "expiresAt" = "expiresAt" - interval '301 seconds'`);
  expect(signsIn(await open(link))).toBe(false);
});

test("signing out ends the session, not only the cookie", async () => {
  const cookie = cookiesOf(await open(await emailedLink()));
  expect((await post("/sign-out", {}, { cookie })).status).toBe(200);
  expect(await memberEmail(new Headers({ cookie }))).toBeNull();
});

test.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)"])("no way of signing in leads to %s", async (evil) => {
  for (const name of ["callbackURL", "errorCallbackURL", "newUserCallbackURL"]) {
    expect((await ask(ADA, { [name]: evil })).status).toBe(403);
    expect((await post("/sign-in/social", { provider: "google", [name]: evil })).status).toBe(403);
    const link = new URL(await emailedLink(`${name}@example.com`));
    link.searchParams.set(name, evil);
    const response = await open(String(link));
    expect(response.status).toBe(403);
    expect(signsIn(response)).toBe(false);
  }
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

test("one visitor gets 20 emails a day sent, and everybody together 80", async () => {
  for (let i = 0; i < 21; i++) await ask(`a${i}@example.com`, {}, { "x-forwarded-for": "203.0.113.1" });
  expect(sent).toHaveLength(20);
  for (let i = 0; i < 61; i++) await ask(`b${i}@example.com`, {}, { "x-forwarded-for": `198.51.100.${i}` });
  expect(sent).toHaveLength(80);
});

test.each([
  ["an image", { "sec-fetch-dest": "image", accept: "image/*" }],
  ["a frame", { ...PAGE_LOAD, "sec-fetch-dest": "iframe" }],
  ["an image in an old Safari", { accept: "image/*,*/*;q=0.5" }],
])("a link loaded as %s does nothing, and still works after", async (_, headers) => {
  const link = await emailedLink();
  const response = await open(link, headers);
  expect([response.status, signsIn(response)]).toEqual([400, false]);
  expect(signsIn(await open(link, { accept: "text/html" }))).toBe(true);
});

test("a link never replaces the account a browser is signed in to, and still works after signing out", async () => {
  const cookie = cookiesOf(await open(await emailedLink()));
  const link = await emailedLink("mallory@example.com");
  const response = await open(link, { ...PAGE_LOAD, cookie });
  expect(response.headers.get("location")).toBe("/sign-in?error=signed-in&next=%2Fmatch%3Fa%3D1");
  expect(signsIn(response)).toBe(false);
  expect(signsIn(await open(link))).toBe(true);
});

test("an email sign-in keeps the address and nothing else about the person", async () => {
  await ask(ADA, { name: "Ada" }, { "x-forwarded-for": "203.0.113.1", "user-agent": "a browser" });
  const link = linkIn(sent[0].text);
  expect(JSON.stringify(await rows("verifications"))).not.toContain(new URL(link).searchParams.get("token"));
  await open(link, { ...PAGE_LOAD, "x-forwarded-for": "203.0.113.1", "user-agent": "a browser" });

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

test("a member can't fill in the empty columns", async () => {
  const cookie = cookiesOf(await open(await emailedLink()));
  expect((await post("/update-user", { name: "Ada", image: "https://pictures.example/ada.png" }, { cookie })).status).toBe(404);
  expect(await rows("members")).toMatchObject([{ name: "", image: null }]);
});

test("Google joins the account the email link made", async () => {
  await open(await emailedLink());
  expect(signsIn(await withGoogle())).toBe(true);
  expect(await rows("members")).toHaveLength(1);
  expect(await rows("accounts")).toMatchObject([{ providerId: "google", ...EMPTY }]);
});

test("Google stays out of an existing account when it hasn't checked the address", async () => {
  await open(await emailedLink());
  const response = await withGoogle({ email_verified: false });
  expect(response.headers.get("location")).toBe("/sign-in?error=google&error=account_not_linked");
  expect(signsIn(response)).toBe(false);
  expect(await rows("accounts")).toEqual([]);
});

test("signing in gives no second allowance of sprites", async () => {
  const from = { "x-forwarded-for": "203.0.113.1" };
  for (let i = 0; i < 10; i++) await take({ name: "sprite", most: 10, hours: 24 }, visitorKey(new Headers(from)));
  const cookie = cookiesOf(await open(await emailedLink(), { ...PAGE_LOAD, ...from }));
  const body = new Uint8Array(await (await import("sharp")).default({ create: { width: 300, height: 400, channels: 3, background: "#875" } }).jpeg().toBuffer());
  const response = await makeSprite(new Request(`${SITE}/api/sprite`, { method: "POST", body, headers: { ...from, cookie, host: "localhost:3000", origin: SITE } }));
  expect(response.status).toBe(429);
});

test("without an email key the link goes to the log, outside production only", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  await ask();
  expect(network).not.toHaveBeenCalled();
  expect(signsIn(await open(linkIn(String(log.mock.calls[0][0]))))).toBe(true);

  log.mockClear();
  vi.stubEnv("NODE_ENV", "production");
  expect((await ask()).status).toBe(503);
  expect(log).not.toHaveBeenCalled();
});

test("a failed email is logged without the address or the link", async () => {
  resend = () => Response.json({ statusCode: 422, name: "validation_error", message: `can't send to ${ADA}` }, { status: 422 });
  expect((await ask()).status).toBe(200);
  expect(consoleError.mock.calls).toEqual([["sign-in email failed: Resend answered 422 validation_error"]]);
});

test("without a database everybody is a guest, and the log says so", async () => {
  const cookie = cookiesOf(await open(await emailedLink()));
  const broken = vi.spyOn(db, "query").mockRejectedValue(new Error(`lost while reading ${ADA}`));
  expect(await memberEmail(new Headers({ cookie }))).toBeNull();
  broken.mockRestore();
  expect(consoleError).toHaveBeenCalledWith("sign-in: no answer from the database");
  expect(JSON.stringify(consoleError.mock.calls)).not.toContain(ADA);
});
