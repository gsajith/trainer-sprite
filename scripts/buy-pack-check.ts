// The `buy-pack` line of .github/local-checks: buys a pack with a test card as a member and as a guest (scripts/buy-pack.ts)
// when the branch changes a file that payments, sign-in or cookies depend on, and says so when it doesn't.
//
// It runs in a copy of the commit, in a temporary folder with a server of its own. So it needs nobody to stop the
// dev server here, and Next.js allows only one per folder.
//
// It exits with 1 when a purchase failed and with 2 when it could not run, such as without an answer from the database or Stripe.
//
// What it prints can end up in a public comment, so of the runs it prints only publicLines(). All they said, with
// secrets taken out, goes to buy-pack.log in the git folder.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { printable, readSettings } from "./buy-pack.ts";
import { COULD_NOT_RUN } from "./preflight.ts";
import { ownMessages, publicLines } from "./public-lines.ts";

const PATHS = [
  /^app\/(api\/(auth|credits|generate|match|sprite|stripe)|account|coins|counts|pricing|sign-in|sprite)\//,
  /^app\/(match\/)?actions\.ts$/,
  /^app\/(machine\/(buy|input|slot)|account|page|report-stage|sprite-maker|sprite-screen|unlock|use-looks|who|match\/page)\.tsx?$/,
  /^lib\/(auth\/.*|access|account|attempts|checked|credits|guest|kept-photo|match-store|pack|runs)\.ts$/,
  /^db\//,
  /^(proxy|next\.config)\.ts$/,
  /^package(-lock)?\.json$/,
  /^scripts\/((buy-pack(-check|-rows)?|preflight|public-lines)\.ts|(dev|columns)\.mjs)$/,
  /^\.github\/local-checks$/,
];

/** Whether a change to this file can break a purchase. Tests and styles can't. */
export const counts = (file: string) => !/\.test\.tsx?$|\.css$/.test(file) && PATHS.some((path) => path.test(file));

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

function main() {
  // --no-renames, so a file that moved away still counts.
  const changed = git("diff", "--name-only", "--no-renames", git("merge-base", "origin/main", "HEAD"), "HEAD").split("\n").filter(counts);
  if (!changed.length) return console.log("Skipped: the branch changes no file of payments, sign-in or cookies.");
  console.log(`Buying a pack, because the branch changes ${changed.join(", ")}`);

  const log = git("rev-parse", "--path-format=absolute", "--git-path", "buy-pack.log");
  writeFileSync(log, "");
  const settings = readSettings();
  const own = ownMessages();
  const copy = mkdtempSync(join(tmpdir(), "buy-pack-"));
  /** Runs one step in the copy. False when it failed or could not run, which then is what this exits with. */
  const step = (name: string, command: string, args: string[]) => {
    const { status, stdout, stderr } = spawnSync(command, args, { cwd: copy, encoding: "utf8", timeout: 600_000, maxBuffer: 2 ** 26 });
    const output = `${stdout ?? ""}\n${stderr ?? ""}`;
    appendFileSync(log, `${name}\n${output.split("\n").map((line) => printable(line, settings)).join("\n")}\n`);
    process.exitCode = status === 0 ? 0 : status === COULD_NOT_RUN ? COULD_NOT_RUN : 1;
    console.log([`${name}: ${["passed", "FAILED", "COULD NOT RUN"][process.exitCode]}`, ...publicLines(output, own).slice(-10)].join("\n  "));
    return status === 0;
  };
  try {
    execFileSync("tar", ["-x", "-C", copy], { input: execFileSync("git", ["archive", "HEAD"], { maxBuffer: 2 ** 30, stdio: ["ignore", "pipe", "ignore"] }), stdio: ["pipe", "ignore", "ignore"] });
    if (existsSync(".env.local")) symlinkSync(realpathSync(".env.local"), join(copy, ".env.local"));
    const passed =
      step("Install", "npm", ["ci", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund"]) &&
      step("As a member", process.execPath, ["scripts/buy-pack.ts"]) &&
      step("As a guest", process.execPath, ["scripts/buy-pack.ts", "--guest"]);
    if (passed) return;
    console.log("The full output, with secrets taken out, is on the machine that ran this: git rev-parse --git-path buy-pack.log");
  } finally {
    rmSync(copy, { recursive: true, force: true }); // stops a server that is still there, too (scripts/dev.mjs)
  }
}

if (import.meta.main)
  try {
    main();
  } catch (error) {
    console.log(`The check itself broke: ${error instanceof Error ? error.name : "no error"}`); // not its message, for the same reason
    process.exitCode = 1;
  }
