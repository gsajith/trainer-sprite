import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { browserKey, VISITOR_COOKIE } from "@/lib/access";
import { setQuery } from "@/lib/match-store";
import { endRun, startRun } from "@/lib/runs";
import { SCHEMA } from "@/lib/test-schema";
import { OWN_PAGE } from "@/lib/visit";
import { GET as getPicture } from "@/app/api/sprite/[run]/route";
import { deleteSprite } from "./actions";
import NotFound from "./not-found";
import SpritePage, { metadata } from "./page";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));
let signedIn: { id: string; email: string } | null = null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => signedIn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh: () => {} }), usePathname: () => "/sprite/1", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const db = new PGlite();
const element = (run: string) => SpritePage({ params: Promise.resolve({ run }) });
const page = async (run: string) => renderToStaticMarkup(await element(run));
/** The sprite the page hands to the machine, which paints it in the browser. It isn't in the page's text. */
const shown = async (run: string) => (await element(run)).props.sprite;
const SMALL = `data:image/png;base64,${btoa("small")}`;
const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";
/** What the table keeps of every run, without the columns that are empty. */
const rows = async () => (await db.query<Record<string, unknown>>("select * from sprite_runs")).rows.map((row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)));
const EMPTIED = { id: expect.any(String), kind: "front", started: expect.any(Date), cost: "0", problem: "gone", free_for: expect.any(String), free_slot: 1, free_browser: expect.any(String) };

/** A finished sprite of this browser, and of the member who was signed in there. */
async function drawn(member?: string) {
  const run = randomUUID();
  await startRun(run, browserKey("this browser"), randomUUID(), undefined, member);
  await endRun(run, { sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost: 0 }, "a fingerprint");
  return run;
}

beforeEach(async () => {
  await db.exec(SCHEMA);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  for (const name of ["TYPESAFE_API_KEY", "DATABASE_URL"]) vi.stubEnv(name, "set");
  jar.set(VISITOR_COOKIE, "this browser");
  signedIn = null;
});
afterEach(() => vi.unstubAllEnvs());

test("the page shows the sprite in the machine, and the day it goes", async () => {
  const run = await drawn();
  await db.query("update sprite_runs set started = '2099-01-31T12:00:00Z'");
  const html = await page(run);
  expect(await shown(run)).toBe(SMALL);
  expect(html).toContain("Save as image");
  expect(html).toContain("March 2, 2099");
});

test("search engines are told to stay away, whatever the rest of the site says", () => {
  expect(metadata.robots).toEqual({ index: false, follow: false });
});

test("without a sprite there is no page, and one that is still drawn says so", async () => {
  for (const run of [randomUUID(), "1", "1' or true --"]) await expect(page(run)).rejects.toThrow(NOT_FOUND);
  const running = randomUUID();
  await startRun(running, browserKey("this browser"), randomUUID());
  expect(await page(running)).toContain("One moment...");
  jar.set(VISITOR_COOKIE, "another browser");
  const seen = await page(running);
  expect(seen).toContain("20-30");
  expect(seen).not.toMatch(/One moment|coins/); // the maker's key and count
  jar.set(VISITOR_COOKIE, "this browser");
  await endRun(running, { problem: "refused", cost: 0 }, "unused");
  await expect(page(running)).rejects.toThrow(NOT_FOUND);
  const old = await drawn();
  await db.query("update sprite_runs set started = now() - interval '31 days'");
  await expect(page(old)).rejects.toThrow(NOT_FOUND);
});

test("in place of a sprite that is gone stands an empty machine", async () => {
  const text = renderToStaticMarkup(await NotFound());
  for (const words of ["No sprite here", "It has been deleted.", "Make a sprite"]) expect(text).toContain(words);
  expect(text).not.toMatch(/coins|30 days/);
});

test("the browser that made it can delete it, and only the id and what counts stay", async () => {
  const run = await drawn();
  expect(await page(run)).toContain(">Delete</button>");
  await expect(deleteSprite(run)).rejects.toThrow("NEXT_REDIRECT");
  expect(await rows()).toEqual([{ ...EMPTIED, id: run }]);
  await expect(page(run)).rejects.toThrow(NOT_FOUND);
});

test("another browser sees the sprite but can't delete it", async () => {
  const run = await drawn();
  for (const other of ["another browser", undefined]) {
    if (other) jar.set(VISITOR_COOKIE, other);
    else jar.delete(VISITOR_COOKIE);
    const html = await page(run);
    expect(await shown(run)).toBe(SMALL);
    expect(html).toContain("Make your own");
    expect(html).not.toContain(">Delete</button>");
    await expect(deleteSprite(run)).rejects.toThrow("NEXT_REDIRECT"); // back to the page, which still shows it
  }
  expect(await rows()).toMatchObject([{ id: run, sprite: expect.any(Uint8Array) }]);
});

const members = () => db.exec(`insert into members (id, name, email, "emailVerified") values ('ada', '', 'ada', true), ('bob', '', 'bob', true)`);
const ADA = { id: "ada", email: "ada" };

test("an account's sprite opens for everybody long after 30 days, and says no day", async () => {
  await members();
  const run = await drawn("ada");
  await db.query("update sprite_runs set started = now() - interval '400 days'");
  for (const [who, browser] of [[ADA, "this browser"], [ADA, "another browser"], [null, "another browser"]] as const) {
    signedIn = who;
    jar.set(VISITOR_COOKIE, browser);
    const html = await page(run);
    expect(await shown(run)).toBe(SMALL);
    expect(html).not.toMatch(/saved until|to save it to your account/);
    expect(html).toContain(who ? ">Delete</button>" : "Make your own");
    expect((await getPicture(new Request("http://site"), { params: Promise.resolve({ run }) })).status).toBe(200);
  }
});

test("a member deletes their sprite in any browser, and nobody else's", async () => {
  await members();
  const run = await drawn("ada");
  jar.set(VISITOR_COOKIE, "another browser");
  for (const who of [null, { id: "bob", email: "bob" }]) {
    signedIn = who;
    expect(await page(run)).not.toContain(">Delete</button>");
    await expect(deleteSprite(run)).rejects.toThrow("NEXT_REDIRECT");
    expect(await shown(run)).toBe(SMALL);
  }
  signedIn = ADA;
  jar.delete(VISITOR_COOKIE);
  await expect(deleteSprite(run)).rejects.toThrow("NEXT_REDIRECT");
  expect(await rows()).toEqual([{ ...EMPTIED, id: run }]);
});

test("a running drawing can't be deleted, so there is never room for a second one", async () => {
  const run = randomUUID();
  await startRun(run, browserKey("this browser"), randomUUID());
  await expect(deleteSprite(run)).rejects.toThrow("NEXT_REDIRECT");
  expect(await startRun(randomUUID(), browserKey("this browser"), randomUUID())).toEqual({ run, state: "running" });
});

test("a delete that the database doesn't answer says so, and the page fails without quoting the error", async () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  setQuery(async () => {
    throw new Error("a secret address");
  });
  expect(await deleteSprite(randomUUID())).toBe("That didn't work. Try again.");
  await expect(page(randomUUID())).rejects.toThrow("sprite page: no answer from the database");
  expect(consoleError.mock.calls).toEqual([["delete failed: no answer from the database"]]);
});

test("only its maker's page says that it is their own, which keeps their visit from counting as a share", async () => {
  const run = await drawn();
  const own = `<meta name="${OWN_PAGE}"/>`;
  expect(await page(run)).toContain(own);
  jar.set(VISITOR_COOKIE, "another browser");
  expect(await page(run)).not.toContain(own);
});
