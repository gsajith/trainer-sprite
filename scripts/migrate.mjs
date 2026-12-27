// `npm run migrate`: creates the tables in the database DATABASE_URL names. Vercel runs it before
// each production build (vercel.json), so new code never meets an old database.
import { readFileSync } from "node:fs";
import { Client } from "@neondatabase/serverless";

// Node's own error for a broken address prints all of it, password included.
if (!URL.canParse(process.env.DATABASE_URL ?? "")) {
  console.error("DATABASE_URL is missing or isn't an address.");
  process.exit(1);
}

const client = new Client(process.env.DATABASE_URL);
await client.connect();
try {
  await client.query(readFileSync("db/match.sql", "utf8"));
} finally {
  await client.end();
}
console.log("Database is up to date.");
