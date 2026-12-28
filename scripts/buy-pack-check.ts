// The `buy-pack` line of .github/local-checks: buys a pack with a test card as a member and as a guest (scripts/buy-pack.ts)
// when the branch changes a file that payments, sign-in or cookies depend on, and says so when it doesn't.
//
// It runs in a copy of the commit, in a temporary folder with a server of its own. So it needs nobody to stop the
// dev server here, and Next.js allows only one per folder.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PATHS = [
  /^app\/(api\/(auth|credits|generate|match|sprite|stripe)|account|sign-in|sprite)\//,
  /^app\/(match\/)?actions\.ts$/,
  /^app\/(account|page|sprite-maker|sprite-screen|unlock|who|match\/page)\.tsx?$/,
  /^lib\/(auth\/.*|access|account|checked|credits|guest|match-store|pack|runs)\.ts$/,
  /^db\//,
  /^(proxy|next\.config)\.ts$/,
  /^package(-lock)?\.json$/,
  /^scripts\/(buy-pack(-check)?\.ts|(dev|columns)\.mjs)$/,
  /^\.github\/local-checks$/,
];

/** Whether a change to this file can break a purchase. Tests and styles can't. */
export const counts = (file: string) => !/\.test\.tsx?$|\.css$/.test(file) && PATHS.some((path) => path.test(file));

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

function main() {
  // --no-renames, so a file that moved away still counts.
  const changed = git("diff", "--name-only", "--no-renames", git("merge-base", "origin/main", "HEAD"), "HEAD").split("\n").filter(counts);
  if (!changed.length) return console.log("Skipped: the branch changes no file of payments, sign-in or cookies.");
  console.log(`Buying a pack, because the branch changes ${changed.join(", ")}`);

  const copy = mkdtempSync(join(tmpdir(), "buy-pack-"));
  try {
    const archive = execFileSync("git", ["archive", "HEAD"], { maxBuffer: 2 ** 30 });
    execFileSync("tar", ["-x", "-C", copy], { input: archive });
    if (existsSync(".env.local")) symlinkSync(realpathSync(".env.local"), join(copy, ".env.local"));
    execFileSync("npm", ["ci", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: copy, stdio: "ignore" });
    for (const buyer of [[], ["--guest"]]) {
      console.log(buyer.length ? "As a guest:" : "As a member:");
      execFileSync(process.execPath, ["scripts/buy-pack.ts", ...buyer], { cwd: copy, stdio: "inherit", timeout: 600_000 });
    }
  } catch (error) {
    // Its message names the command only. What a run has to say it printed itself.
    console.error(error instanceof Error ? error.message.split("\n")[0] : "failed");
    process.exitCode = 1;
  } finally {
    rmSync(copy, { recursive: true, force: true }); // stops a server that is still there, too (scripts/dev.mjs)
  }
}

if (import.meta.main) main();
