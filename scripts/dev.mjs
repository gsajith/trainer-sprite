// `npm run dev`: starts Next.js on a free port, so every worktree can run its own server, and
// writes the address to .dev-url once it answers. The file goes when the server stops. PORT picks the port:
// Google sign-in works on 3000 only.
import { spawn } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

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
// Sign-in links lead to this server and not to another worktree's.
const env = { ...process.env, BETTER_AUTH_URL: url };
const next = spawn("node_modules/.bin/next", args, { stdio: "inherit", env });
next.on("exit", (code) => {
  // Next.js refuses a second server in one folder. The .dev-url there belongs to the first.
  if (wroteUrl) rmSync(".dev-url", { force: true });
  process.exit(code ?? 0);
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => next.kill(signal));
// Removing the worktree stops its server too. Orca's archive script finds servers with lsof, which
// doesn't list Next.js's on Linux.
setInterval(() => existsSync("package.json") || next.kill(), 1000);

while (!(await fetch(url).catch(() => null))) await sleep(200);
writeFileSync(".dev-url", `${url}\n`);
wroteUrl = true;
