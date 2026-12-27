// `npm run migrate`: creates the tables in the database DATABASE_URL names. Vercel runs it before
// each production build (vercel.json), so new code never meets an old database.
import { readFileSync } from "node:fs";
import { Client } from "@neondatabase/serverless";

try {
  const client = new Client(process.env.DATABASE_URL);
  await client.connect();
  for (const file of ["db/match.sql", "db/auth.sql", "db/credits.sql"]) await client.query(readFileSync(file, "utf8"));
  await client.end();
  console.log("Database is up to date.");
} catch (error) {
  // Errors about a broken address print all of it, password included. The code is enough: Node and
  // Postgres both document theirs.
  console.error(`Migration failed (${error?.code ?? error?.name ?? "unknown error"}). Is DATABASE_URL right?`);
  process.exit(1);
}
