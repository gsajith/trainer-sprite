import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setQuery } from "@/lib/match-store";
import { GET } from "./route";

const db = new PGlite();
const log = vi.spyOn(console, "log").mockImplementation(() => {});
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
const call = (authorization?: string) => GET(new Request("http://site/api/cron/expired-sprites", { headers: authorization ? { authorization } : {} }));
const left = async () => (await db.query<{ visitor: string }>("select visitor from sprite_runs order by visitor")).rows.map(({ visitor }) => visitor);
const ALL = ["failed 23 hours", "failed 25 hours", "sprite 29 days", "sprite 31 days"];

beforeEach(async () => {
  await db.exec(`drop table if exists sprite_runs; ${readFileSync("db/match.sql", "utf8")}`);
  await db.exec(`insert into sprite_runs (id, visitor, started, problem, sprite, fingerprint) values
    (gen_random_uuid(), 'sprite 29 days', now() - interval '29 days', null, 'png', 'print'),
    (gen_random_uuid(), 'sprite 31 days', now() - interval '31 days', null, 'png', 'print'),
    (gen_random_uuid(), 'failed 23 hours', now() - interval '23 hours', 'failed', null, null),
    (gen_random_uuid(), 'failed 25 hours', now() - interval '25 hours', 'failed', null, null)`);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubEnv("CRON_SECRET", "the-cron-secret");
  log.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

test("the daily job deletes sprites after 30 days and failures after a day", async () => {
  expect((await call("Bearer the-cron-secret")).status).toBe(200);
  expect(await left()).toEqual(["failed 23 hours", "sprite 29 days"]);
  expect(log.mock.calls).toEqual([["expired sprites: 2 rows deleted"]]);
});

test("anyone without the secret is refused, and everyone while it is unset", async () => {
  for (const header of [undefined, "Bearer wrong", "the-cron-secret", "Bearer "]) expect((await call(header)).status).toBe(401);
  for (const unset of ["", undefined]) {
    vi.stubEnv("CRON_SECRET", unset);
    for (const header of [undefined, "Bearer ", "Bearer undefined"]) expect((await call(header)).status).toBe(401);
  }
  expect(await left()).toEqual(ALL);
});

test("a database that doesn't answer fails the job, so Vercel's log shows it", async () => {
  setQuery(async () => {
    throw new Error("a secret address");
  });
  expect((await call("Bearer the-cron-secret")).status).toBe(500);
  expect(consoleError.mock.calls).toEqual([["expired sprites not deleted: no answer from the database"]]);
});

test("Vercel calls this route once a day", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
  expect(crons).toEqual([{ path: "/api/cron/expired-sprites", schedule: "0 4 * * *" }]);
});
