import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const script = resolve(import.meta.dirname, "dev.mjs");

// Stands in for `next dev -p <port>`: serves, and refuses to start twice in one folder.
const fakeNext = `#!/usr/bin/env node
const { createServer } = require("node:http");
const { writeFileSync } = require("node:fs");
try { writeFileSync("lock", "", { flag: "wx" }); } catch { process.exit(1); }
createServer((_, res) => res.end(process.env.BETTER_AUTH_URL)).listen(Number(process.argv[process.argv.indexOf("-p") + 1]));
`;

let dir: string;
let servers: { exited: Promise<number | null>; stop: (signal?: NodeJS.Signals) => Promise<number | null> }[];

beforeEach(() => {
  servers = [];
  dir = mkdtempSync(join(tmpdir(), "dev-url-"));
  mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(dir, "package.json"), "{}");
  writeFileSync(join(dir, "node_modules/.bin/next"), fakeNext, { mode: 0o755 });
});

afterEach(async () => {
  await Promise.all(servers.map((server) => server.stop()));
  rmSync(dir, { recursive: true, force: true });
});

function dev() {
  const child = spawn(process.execPath, [script], { cwd: dir });
  const exited = new Promise<number | null>((done) => child.on("exit", done));
  const server = {
    exited,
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
