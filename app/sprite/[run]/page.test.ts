import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken, browserKey, VISITOR_COOKIE } from "@/lib/access";
import { setQuery } from "@/lib/match-store";
import { endRun, startRun } from "@/lib/runs";
import { deleteSprite } from "./actions";
import SpritePage, { metadata } from "./page";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const db = new PGlite();
const page = async (run: string) => renderToStaticMarkup(await SpritePage({ params: Promise.resolve({ run }) }));
const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";
/** What the table keeps of every run, without the columns that are empty. */
const rows = async () => (await db.query<Record<string, unknown>>("select * from sprite_runs")).rows.map((row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)));
const EMPTIED = { id: expect.any(String), kind: "front", started: expect.any(Date), cost: "0", problem: "gone", free_for: expect.any(String), free_slot: 1 };

/** A finished sprite of this browser. */
async function drawn() {
  const run = randomUUID();
  await startRun(run, browserKey("this browser"), randomUUID());
  await endRun(run, { sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost: 0 }, "a fingerprint");
  return run;
}

beforeEach(async () => {
  await db.exec(`drop table if exists sprite_runs, free_spend; ${readFileSync("db/match.sql", "utf8")}`);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  for (const name of ["TYPESAFE_API_KEY", "MATCH_ACCESS_CODE", "DATABASE_URL"]) vi.stubEnv(name, "set");
  jar.set(ACCESS_COOKIE, accessToken());
  jar.set(VISITOR_COOKIE, "this browser");
});
afterEach(() => vi.unstubAllEnvs());

test("the page shows the sprite, both downloads and the day it goes", async () => {
  const run = await drawn();
  await db.query("update sprite_runs set started = '2099-01-31T12:00:00Z'");
  const html = await page(run);
  expect(html).toContain(`src="data:image/png;base64,${btoa("small")}"`);
  expect(html).toContain(`href="data:image/png;base64,${btoa("big")}"`);
  expect(html).toContain("March 2, 2099");
});

test("search engines are told to stay away, whatever the rest of the site says", () => {
  expect(metadata.robots).toEqual({ index: false, follow: false });
});

test("the access code still applies", async () => {
  const run = await drawn();
  jar.delete(ACCESS_COOKIE);
  const html = await page(run);
  expect(html).toContain("Access code");
  expect(html).not.toContain(btoa("small"));
});

test("without a finished sprite there is no page", async () => {
  for (const run of [randomUUID(), "1", "1' or true --"]) await expect(page(run)).rejects.toThrow(NOT_FOUND);
  const running = randomUUID();
  await startRun(running, browserKey("this browser"), randomUUID());
  await expect(page(running)).rejects.toThrow(NOT_FOUND);
  await endRun(running, { problem: "refused", cost: 0 }, "unused");
  await expect(page(running)).rejects.toThrow(NOT_FOUND);
  const old = await drawn();
  await db.query("update sprite_runs set started = now() - interval '31 days'");
  await expect(page(old)).rejects.toThrow(NOT_FOUND);
});

test("the browser that made it can delete it, and only the id and what counts stay", async () => {
  const run = await drawn();
  expect(await page(run)).toContain("Delete this sprite");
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
    expect(html).toContain(btoa("small"));
    expect(html).not.toContain("Delete this sprite");
    await expect(deleteSprite(run)).rejects.toThrow("NEXT_REDIRECT"); // back to the page, which still shows it
  }
  expect(await rows()).toMatchObject([{ id: run, sprite: expect.any(Uint8Array) }]);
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
