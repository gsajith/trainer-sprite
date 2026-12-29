import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setQuery } from "@/lib/match-store";
import { SCHEMA } from "@/lib/test-schema";
import CountsPage from "./page";

let signedIn: { id: string; email: string } | null;
vi.mock("@/lib/auth/auth", () => ({ member: async () => signedIn }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
  notFound: () => {
    throw new Error("not found");
  },
}));

const db = new PGlite();
const query = vi.fn(async (text: string, values: unknown[]) => (await db.query<Record<string, unknown>>(text, values)).rows);
const page = async () => renderToStaticMarkup(await CountsPage());
const OWNER = { id: "owner", email: "Owner@example.com" };
const FIRST = "00000000-0000-4000-8000-000000000001";
const SECOND = "00000000-0000-4000-8000-000000000002";

beforeEach(async () => {
  await db.exec(SCHEMA);
  await db.exec(`insert into checkout_events (attempt, stage, detail, photo, pack, guest, at) values
    ('${FIRST}', 'pack', '', null, 30, true, now() - interval '1 hour'),
    ('${FIRST}', 'start', 'make key', true, null, null, now() - interval '59 minutes'),
    ('${FIRST}', 'checkout', 'opened', null, null, null, now() - interval '58 minutes'),
    ('${SECOND}', 'start', 'coin slot', false, null, null, now() - interval '8 days')`);
  setQuery(query);
  query.mockClear();
  vi.stubEnv("OWNER_EMAIL", " owner@example.com ");
});
afterEach(() => vi.unstubAllEnvs());

test("a guest has to sign in, and any other member finds nothing", async () => {
  signedIn = null;
  await expect(page()).rejects.toThrow("redirect to /sign-in?next=/counts");
  signedIn = { id: "ada", email: "ada@example.com" };
  await expect(page()).rejects.toThrow("not found");
  expect(query).not.toHaveBeenCalled();
});

test.each([undefined, "", " "])("with OWNER_EMAIL set to %o nobody is the owner", async (value) => {
  vi.stubEnv("OWNER_EMAIL", value);
  for (const email of [OWNER.email, "", " "]) {
    signedIn = { id: "owner", email };
    await expect(page()).rejects.toThrow("not found");
  }
});

test("the owner sees how many attempts got to each stage, and each attempt with its stages in order", async () => {
  signedIn = OWNER;
  const html = await page();
  const cells = (name: string) => new RegExp(`<th scope="row">${name}</th>(.*?)</tr>`).exec(html)![1].match(/(?<=<td>)\d+/g);
  expect([cells("Out of coins"), cells("Coin slot"), cells("30 coins"), cells("As a member"), cells("Opened")]).toEqual([["1", "2", "2"], ["0", "1", "1"], ["1", "1", "1"], ["0", "0", "0"], ["1", "1", "1"]]);
  const [first, second] = html.slice(html.indexOf("Newest attempts")).split("<time").slice(1);
  expect(first.match(/(?<=<li>)[^<]+(?= <small>)/g)).toEqual(["Out of coins: make key, photo", "Pressed a pack: 30 coins, guest", "Checkout: opened"]);
  expect(second.match(/(?<=<li>)[^<]+(?= <small>)/g)).toEqual(["Out of coins: coin slot, no photo"]);
});

test("without attempts the page says so", async () => {
  await db.exec("truncate checkout_events");
  signedIn = OWNER;
  expect(await page()).toContain("No attempts yet.");
});

/** The words that the table allows, for the stages that the page breaks down by them. */
const WORDS = [...readFileSync("db/credits.sql", "utf8").split("check ((stage, detail) in (")[1].split("));")[0].matchAll(/\('([^']+)', '([^']+)'\)/g)].map(([, stage, detail]) => [stage, detail]);

test.each(WORDS)("a %s with the word %s is in exactly one named part", async (stage, detail) => {
  await db.exec("truncate checkout_events");
  await db.query("insert into checkout_events (attempt, stage, detail) values ($1, $2, $3)", [FIRST, stage, detail]);
  signedIn = OWNER;
  const html = await page();
  const parts = [...html.matchAll(/<tr class="[^"]*"><th scope="row">([^<]+)<\/th><td>(\d+)<\/td>/g)].filter(([, , count]) => count !== "0").map(([, name]) => name);
  expect(parts).toHaveLength(1);
});

test("the words were found, the one of the old button too", () => {
  expect(WORDS).toContainEqual(["start", "account"]);
});
