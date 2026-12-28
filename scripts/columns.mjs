// Which columns of db/*.sql a database lacks. scripts/dev.mjs asks before it starts the server.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const COLUMNS = "select table_name || '.' || column_name as name from information_schema.columns where table_schema = 'public' order by 1";

/**
 * Makes the tables in an empty database in this process, as `npm run migrate` would, and compares.
 * @param {(sql: string) => Promise<Record<string, unknown>[]>} query runs one statement in the database to check
 */
export async function missingColumns(query) {
  const fresh = new PGlite();
  try {
    for (const name of ["match", "auth", "credits"]) await fresh.exec(readFileSync(`db/${name}.sql`, "utf8"));
    const wanted = (await fresh.query(COLUMNS)).rows;
    const there = new Set((await query(COLUMNS)).map(({ name }) => name));
    return wanted.map(({ name }) => String(name)).filter((name) => !there.has(name));
  } finally {
    await fresh.close();
  }
}
