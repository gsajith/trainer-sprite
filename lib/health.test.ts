import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Health, MOST_AN_HOUR, tell, TOLD } from "./health";
import { setQuery } from "./match-store";
import { SCHEMA } from "./test-schema";

let outside = false;
const behind: (() => Promise<void>)[] = [];
vi.mock("next/server", () => ({
  after: (work: () => Promise<void>) => {
    if (outside) throw new Error("`after` was called outside a request scope");
    behind.push(work);
  },
}));
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
const network = vi.fn<typeof fetch>(async () => Response.json({}));
const db = new PGlite();
const noAnswer = () => setQuery(() => Promise.reject(new Error("no answer")));

const LIMIT: Health = { event: "turned away", limit: "photo limit" };
const BROKEN: Health = { event: "drawing failed", at: "check" };
const MADE: Health = { event: "drawing made", paid: true, seconds: 40, cost: 0.07 };

/** Tells of it so many times and says how many PostHog got. */
async function got(health: Health, times: number) {
  network.mockClear();
  for (let i = 0; i < times; i++) tell(health);
  for (const work of behind.splice(0)) await work();
  return network.mock.calls.length;
}

beforeEach(async () => {
  await db.exec(SCHEMA);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubGlobal("fetch", network);
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
  behind.length = 0;
});
afterEach(() => {
  outside = false;
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test("a flood of one event stops at the day's limit, and hides neither another event nor a drawing that ran", async () => {
  await db.query("insert into match_limits values ('health:turned away,photo limit', now(), $1)", [TOLD.most - 2]);
  expect(await got(LIMIT, 5)).toBe(2);
  expect(await got(BROKEN, 1)).toBe(1);
  expect(await got(MADE, TOLD.most + 1)).toBe(TOLD.most + 1);
  await db.query("update match_limits set since = now() - interval '25 hours'");
  expect(await got(LIMIT, 1)).toBe(1);
});

test("while the database doesn't answer, each server counts for itself, by the hour", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  noAnswer();
  expect(await got(LIMIT, 2 * MOST_AN_HOUR)).toBe(MOST_AN_HOUR);
  expect(await got(BROKEN, 1)).toBe(1);
  expect(await got(MADE, 2 * MOST_AN_HOUR)).toBe(2 * MOST_AN_HOUR);
  vi.setSystemTime(Date.now() + 3_600_000);
  expect(await got(LIMIT, 1)).toBe(1);
});

test("the count waits for the reply, and a drawing that ran doesn't wait for the count", async () => {
  const query = vi.fn(() => new Promise<never>(() => {})); // a database that never says anything
  setQuery(query);
  tell(LIMIT);
  expect(query).not.toHaveBeenCalled();
  behind.length = 0;
  expect(await got(MADE, 1)).toBe(1);
});

test("outside a request it is only logged", () => {
  outside = true;
  tell({ event: "drawing failed", at: "never ended", paid: false });
  expect(consoleError.mock.calls).toEqual([["event not sent to PostHog: no request to send it after"]]);
});
