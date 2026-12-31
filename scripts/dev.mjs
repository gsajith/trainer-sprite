// `npm run dev`: starts Next.js on a free port, so every worktree can run its own server, and
// writes the address to .dev-url once it answers. The file goes when the server stops. PORT picks the port:
// Google sign-in works on 3000 only. It doesn't start when the database lacks a column that db/*.sql has.
// Without a key for the hashes or an access code it makes them up, so the home page and the Match tab open on a fresh worktree.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import nextEnv from "@next/env";
import { ACCESS_COOKIE, accessToken } from "../lib/access.ts";

const shell = { ...process.env }; // for the server, which loads the files itself
// The environment and the .env files as Next.js reads them, into process.env. Without a database the site still starts.
nextEnv.loadEnvConfig(process.cwd(), true);
const database = process.env.DATABASE_URL;
if (database) {
  const missing = await lacking(database).catch((error) => console.warn(`Columns not checked: ${error.message}`));
  if (missing?.length) {
    console.error(`The database lacks ${missing.join(", ")}: run npm run migrate, with DATABASE_URL set to it.`);
    process.exit(1);
  }
}

async function lacking(address) {
  const [{ neon }, { missingColumns }] = await Promise.all([import("@neondatabase/serverless"), import("./columns.mjs")]);
  return missingColumns(async (text) => {
    try {
      return await neon(address, { fetchOptions: { signal: AbortSignal.timeout(10_000) } }).query(text);
    } catch {
      throw new Error("no answer from the database"); // the original can quote the address
    }
  });
}

/** What lib/access.ts needs and this server lacks, for this run only. Only this script makes them up, and never for production. */
function madeUp() {
  const missing = ["MATCH_ACCESS_CODE", "TYPESAFE_API_KEY"].filter((name) => !process.env[name]);
  if (!missing.length || process.env.NODE_ENV === "production") return {};
  const values = Object.fromEntries(missing.map((name) => [name, randomBytes(24).toString("hex")]));
  // Jev refuses a made-up key, so the drawing and the check are made up too, unless something else was asked for.
  if (values.TYPESAFE_API_KEY && process.env.SPRITE_FAKE === undefined) values.SPRITE_FAKE = "1";
  console.log(`Made up for this server: ${Object.keys(values).join(", ")}.`);
  return values;
}

const port = await new Promise((resolve) => {
  const probe = createServer().listen(Number(process.env.PORT ?? 0), "localhost", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const url = `http://localhost:${port}`;

let wroteUrl = false;
// Only this machine can reach it: it starts unattended and will read keys from .env.local.
const args = ["dev", "-H", "localhost", "-p", String(port)];
const made = madeUp();
// Sign-in links lead to this server and not to another worktree's.
const env = { ...shell, ...made, BETTER_AUTH_URL: url };
const next = spawn("node_modules/.bin/next", args, { stdio: "inherit", env });
next.on("exit", (code) => {
  // Next.js refuses a second server in one folder. The .dev-url there belongs to the first.
  if (wroteUrl) for (const file of [".dev-url", ".dev-cookie"]) rmSync(file, { force: true });
  process.exit(code ?? 0);
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => next.kill(signal));
// Removing the worktree stops its server too. Orca's archive script finds servers with lsof, which
// doesn't list Next.js's on Linux.
setInterval(() => existsSync("package.json") || next.kill(), 1000);

while (!(await fetch(url).catch(() => null))) await sleep(200);
// For npm run access-cookie. Only when both are made up: with a real one the cookie would tell something about it.
rmSync(".dev-cookie", { force: true }); // a server that was killed leaves its own
if (made.MATCH_ACCESS_CODE && made.TYPESAFE_API_KEY) {
  Object.assign(process.env, made); // where accessToken reads them
  writeFileSync(".dev-cookie", `${ACCESS_COOKIE}=${accessToken()}\n`, { mode: 0o600 });
}
writeFileSync(".dev-url", `${url}\n`);
wroteUrl = true;
