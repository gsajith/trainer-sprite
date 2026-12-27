// `npm run migrate`: creates the tables in the database DATABASE_URL names. Vercel runs it before
// each production build (vercel.json), so new code never meets an old database.
import { readFileSync } from "node:fs";
import { Client } from "@neondatabase/serverless";

const client = new Client(process.env.DATABASE_URL);
await client.connect();
try {
  await client.query(readFileSync("db/match.sql", "utf8"));
} finally {
  await client.end();
}
console.log("Database is up to date.");
