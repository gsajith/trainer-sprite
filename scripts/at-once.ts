// Real connections for scripts/at-once.check.ts. PGlite, which `npm test` uses, has one connection, so there two
// statements never run at the same moment, and a check passes without the unique index or the lock it is about.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { Client } from "@neondatabase/serverless";
import { setQuery } from "@/lib/match-store";

export const CONNECTIONS = 20;
const TABLES = ["db/match.sql", "db/auth.sql", "db/credits.sql"];

/**
 * Makes the tables in a schema of their own on the dev database, and sends everything lib/ asks the database there.
 * The dev database is the one in .env.local, whatever DATABASE_URL the shell has.
 */
export async function scratch() {
  const address = parseEnv(readFileSync(".env.local", "utf8")).DATABASE_URL ?? "";
  if (!URL.canParse(address)) throw new Error(".env.local has no DATABASE_URL"); // the error of new URL() quotes the address
  const url = new URL(address);
  url.hostname = url.hostname.replace("-pooler.", "."); // the pooler hands each statement any connection, without its schema
  const schema = `at_once_${Date.now()}_${randomBytes(4).toString("hex")}`;
  const clients = await Promise.all(
    Array.from({ length: CONNECTIONS }, async () => {
      const client = new Client(url.href);
      await client.connect();
      await client.query(`set search_path to ${schema}`); // only this one, so a missing table is an error and never the real table
      return client;
    }),
  );
  const drop = async () => {
    await clients[0].query(`drop schema if exists ${schema} cascade`);
    const left = (await clients[0].query("select nspname from pg_namespace where nspname like 'at\\_once\\_%'")).rows;
    await Promise.all(clients.map((client) => client.end()));
    return { schema, left: left.map(({ nspname }) => String(nspname)) };
  };
  try {
    await clients[0].query(`create schema ${schema}`);
    for (const file of TABLES) await clients[0].query(readFileSync(file, "utf8"));
  } catch (error) {
    await drop();
    throw error;
  }

  const own = new AsyncLocalStorage<Client>();
  setQuery(async (text, values) => (await (own.getStore() ?? clients[0]).query(text, values)).rows);
  return {
    sql: async (text: string) => (await clients[0].query(text)).rows,
    /** Runs the work on every connection at the same moment. Each run is told its number, from 0. */
    atOnce: <T>(work: (n: number) => Promise<T>) => Promise.all(clients.map((client, n) => own.run(client, () => work(n)))),
    /** Removes the schema, and names those that other runs left or still use. */
    drop,
  };
}
