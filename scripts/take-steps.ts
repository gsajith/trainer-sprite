// `npm run take-steps`: when and where the demo take of /screens?state=spin edits the picture, for a pointer drawn over the recording. It plays the take of
// both sets in a window of 1080 x 1350 and prints each one's `window.__take` with the commit it belongs to, because any change to the look can move a step.
//
// It uses the server that .dev-url names, or starts one when none answers. The pairs come from that server's SPIN_FOLDER.
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { devServer } from "./outline-check.ts";
import { exitCode, openTwice } from "./preflight.ts";

const SETS = [1, 2];
/** The take saves about 16 seconds after the page opens. */
const LIMIT = 60_000;

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

async function main() {
  const commit = `${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain") ? " with uncommitted changes" : ""}`;
  const { url, child } = await devServer();
  try {
    const browser = await chromium.launch({ executablePath: process.env.SHOT_BROWSER });
    try {
      const takes = await Promise.all(
        SETS.map(async (set) => {
          const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
          await openTwice(() => page.goto(`${url}/screens?state=spin&take&demo&bare${set > 1 ? `&set=${set}` : ""}`));
          await page.waitForFunction(() => window.__take?.at(-1)?.what === "save", undefined, { timeout: LIMIT });
          return page.evaluate(() => window.__take!);
        }),
      );
      console.log(`Commit ${commit}`);
      takes.forEach((steps, i) => console.log(`\nSet ${SETS[i]}\n[\n${steps.map((step) => `  ${JSON.stringify(step)}`).join(",\n")}\n]`));
    } finally {
      await browser.close();
    }
  } finally {
    child?.kill();
  }
}

main().catch((error) => {
  console.error(`take-steps: ${error instanceof Error ? error.message : error}`);
  process.exitCode = exitCode(error);
});
