// The home page says whether the next sprite uses a coin, and a start goes by that. Both are the real ones here, on one database.
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import type { ReactElement } from "react";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken, VISITOR_COOKIE } from "@/lib/access";
import { guestCookie, keyOfGuest, newGuestValue } from "@/lib/guest";
import { setQuery } from "@/lib/match-store";
import { MOST_LARGE_SPRITE_COST, MOST_SPRITE_COST } from "@/lib/sprite-generator";
import { SCHEMA } from "@/lib/test-schema";
import { POST } from "./api/sprite/route";
import Home from "./page";

const jar = new Map<string, string>();
const ADDRESS = { "x-forwarded-for": "203.0.113.1" };
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
  headers: async () => new Headers(ADDRESS),
}));
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => null }));
vi.mock("next/server", () => ({ after: () => {} })); // the start's answer is all that counts, so nothing is drawn

const db = new PGlite();
const photo = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#875" } }).jpeg().toBuffer();

beforeEach(async () => {
  await db.exec(SCHEMA);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  for (const name of ["TYPESAFE_API_KEY", "MATCH_ACCESS_CODE", "DATABASE_URL"]) vi.stubEnv(name, "set");
  vi.stubEnv("SPRITE_FAKE", "1");
  vi.stubEnv("PHOTO_FINGERPRINT_SECRET", "a value for tests, longer than 32 characters");
  vi.spyOn(console, "log").mockImplementation(() => {});
  const guest = newGuestValue();
  jar.set(ACCESS_COOKIE, accessToken());
  jar.set(VISITOR_COOKIE, "this browser");
  jar.set(guestCookie(), guest);
  await db.query("insert into credit_purchases (checkout_session, browser, credits) values ('cs_live_1', $1, 1)", [keyOfGuest(guest)]);
});
afterEach(() => vi.unstubAllEnvs());

/** What the start answers to a press on the page as it is now, by a visitor who goes on after a warning. */
async function press() {
  const { credits, usesCredit } = ((await Home()) as ReactElement<{ credits: number; usesCredit: boolean }>).props;
  expect(credits).toBe(1);
  const headers = { ...ADDRESS, host: "site", origin: "http://site", "x-run": randomUUID(), "x-anyway": "1", ...(usesCredit && { "x-credit": "1" }) };
  const response = await POST(new Request("http://site/api/sprite", { method: "POST", body: new Uint8Array(photo), headers }));
  const { error, state } = await response.json();
  return error ?? state;
}

// Around each amount that a drawing reserves, on a day's first drawing and on a later one, which reserve in different ways.
const STEP = 0.0001;
const CAPS = [MOST_SPRITE_COST, MOST_LARGE_SPRITE_COST].flatMap((amount) =>
  [-STEP, 0, STEP].flatMap((off) => [0, MOST_SPRITE_COST].map((spent) => ({ left: (amount + off).toFixed(6), spent, cap: (spent + amount + off).toFixed(6) }))),
);

test.each(["", "1"].flatMap((setting) => ["1", "4", "more"].map((people) => [setting, people])))(
  "with GROUP_SPRITES=%j a visitor with a coin can draw %s, whatever is left of the daily cap",
  async (setting, people) => {
    vi.stubEnv("GROUP_SPRITES", setting);
    vi.stubEnv("CHECK_FAKE", people);
    const answers = [];
    for (const { left, spent, cap } of CAPS) {
      await db.exec("delete from sprite_runs; delete from free_spend");
      if (spent) await db.query("insert into free_spend (day, usd) values ((now() at time zone 'utc')::date, $1)", [spent]);
      vi.stubEnv("DAILY_BUDGET_USD", cap);
      answers.push({ left, spent, answer: await press() });
    }
    expect(answers).toEqual(CAPS.map(({ left, spent }) => ({ left, spent, answer: "running" })));
  },
);
