import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";
import { SCHEMA } from "@/lib/test-schema";
import { missingColumns } from "./columns.mjs";

test("names the columns that a database lacks, and not those it has too many", async () => {
  const db = new PGlite();
  const missing = () => missingColumns(async (sql) => (await db.query<Record<string, unknown>>(sql)).rows);
  await db.exec(SCHEMA);
  expect(await missing()).toEqual([]);
  await db.exec("alter table credit_purchases drop column email; alter table sprite_runs add column from_another_branch text; drop table free_spend");
  expect(await missing()).toEqual(["credit_purchases.email", "free_spend.day", "free_spend.usd"]);
}, 20_000);
