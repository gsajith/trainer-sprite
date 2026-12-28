import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, hasAccess } from "../lib/access.ts";

const script = resolve(import.meta.dirname, "dev.mjs");

// Stands in for `next dev -p <port>`: serves, and refuses to start twice in one folder.
const fakeNext = `#!/usr/bin/env node
const { createServer } = require("node:http");
const { writeFileSync } = require("node:fs");
try { writeFileSync("lock", "", { flag: "wx" }); } catch { process.exit(1); }
createServer((req, res) => res.end(req.url === "/env" ? JSON.stringify(process.env) : process.env.BETTER_AUTH_URL)).listen(Number(process.argv[process.argv.indexOf("-p") + 1]));
`;

let dir: string;
let servers: { exited: Promise<number | null>; output: () => string; stop: (signal?: NodeJS.Signals) => Promise<number | null> }[];

beforeEach(() => {
  servers = [];
  dir = mkdtempSync(join(tmpdir(), "dev-url-"));
  mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(dir, "package.json"), "{}");
  writeFileSync(join(dir, "node_modules/.bin/next"), fakeNext, { mode: 0o755 });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(servers.map((server) => server.stop()));
  rmSync(dir, { recursive: true, force: true });
});

function dev(settings: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = { ...process.env, NODE_ENV: undefined, MATCH_ACCESS_CODE: undefined, TYPESAFE_API_KEY: undefined, SPRITE_FAKE: undefined, ...settings };
  const child = spawn(process.execPath, [script], { cwd: dir, env: env as NodeJS.ProcessEnv });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  const exited = new Promise<number | null>((done) => child.on("exit", done));
  const server = {
    exited,
    output: () => output,
    stop: (signal?: NodeJS.Signals) => {
      child.kill(signal);
      return exited;
    },
  };
  servers.push(server);
  return server;
}

const devUrl = () => readFileSync(join(dir, ".dev-url"), "utf8").trim();
// The file exists for a moment before the address is in it.
const running = () =>
  vi.waitFor(
    () => {
      const url = devUrl();
      if (!url) throw new Error("no address in .dev-url yet");
      return url;
    },
    { timeout: 5000 },
  );

// Ctrl+C, a plain kill, and a closed terminal.
test.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)("the address in .dev-url answers, and goes on %s", async (signal) => {
  const server = dev();
  const url = await running();
  const response = await fetch(url);
  expect(await response.text()).toBe(url); // what sign-in links start with

  await server.stop(signal);
  expect(existsSync(join(dir, ".dev-url"))).toBe(false);
});

test("a second server that is refused leaves the first one's address", async () => {
  dev();
  const url = await running();

  expect(await dev().exited).toBe(1);
  expect(devUrl()).toBe(url);
});

test("the server stops when its worktree is removed", async () => {
  const server = dev();
  const url = await running();

  rmSync(dir, { recursive: true });
  await server.exited;
  await expect(fetch(url)).rejects.toThrow();
});

/** What the server was started with. */
const settingsOf = async (url: string): Promise<Record<string, string>> => (await fetch(`${url}/env`)).json();
const printCookie = () => spawnSync(process.execPath, [resolve(import.meta.dirname, "access-cookie.mjs")], { cwd: dir, encoding: "utf8" });

test("a server without the access settings makes them up, says so and has a cookie that opens it", async () => {
  const server = dev();
  const { MATCH_ACCESS_CODE, TYPESAFE_API_KEY, SPRITE_FAKE } = await settingsOf(await running());
  expect(SPRITE_FAKE).toBe("1");
  expect(server.output()).toContain("Made up for this server: MATCH_ACCESS_CODE, TYPESAFE_API_KEY, SPRITE_FAKE.");
  expect(server.output()).not.toContain(MATCH_ACCESS_CODE);
  expect(server.output()).not.toContain(TYPESAFE_API_KEY);

  for (const [name, value] of Object.entries({ MATCH_ACCESS_CODE, TYPESAFE_API_KEY, DATABASE_URL: "set" })) vi.stubEnv(name, value);
  const [name, value] = printCookie().stdout.trim().split("=");
  expect(name).toBe(ACCESS_COOKIE);
  expect(hasAccess(value)).toBe(true);

  await server.stop();
  expect(printCookie()).toMatchObject({ status: 1, stdout: "" });
});

// A cookie made with a real setting could open the real site, or help to guess the code.
test.each([
  ["MATCH_ACCESS_CODE", ".env.local"],
  ["TYPESAFE_API_KEY", ".env.local"],
  ["TYPESAFE_API_KEY", ".env.development"],
])("a real %s in %s is left for Next.js to read, and no cookie is printed", async (name, file) => {
  writeFileSync(join(dir, file), `${name}=real\n`);
  writeFileSync(join(dir, ".dev-cookie"), "left by a server that was killed");
  dev();
  expect(await settingsOf(await running())).not.toHaveProperty(name);
  expect(printCookie()).toMatchObject({ status: 1, stdout: "" });
});

test("nothing is made up for production", async () => {
  const server = dev({ NODE_ENV: "production" });
  const settings = await settingsOf(await running());
  for (const name of ["MATCH_ACCESS_CODE", "TYPESAFE_API_KEY", "SPRITE_FAKE"]) expect(settings).not.toHaveProperty(name);
  expect(server.output()).toBe("");
  expect(printCookie().status).toBe(1);
});
