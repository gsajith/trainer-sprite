// The `name-fit` line of .github/local-checks: fails when the site's name over a finished sprite is small in a window that has room for the full one, or
// full in one where it makes the picture smaller. It says so when the branch changes no file that sizes either.
//
// The rule is a container query in app/machine/machine.module.css whose numbers repeat the sizes of the machine around the picture, so a change to those
// has to change the rule too. This finds the height at which the full name starts to cost the picture something, and looks at the pixel on either side.
//
// It uses the server that .dev-url names, or starts one when none answers.
import { chromium, type Page, webkit } from "playwright-core";
import { applies, devServer } from "./outline-check.ts";
import { exitCode, openTwice } from "./preflight.ts";

const PATHS = [/^app\/(machine|lineup)\/.*\.css$/, /^app\/machine\/(machine|output)\.tsx$/, /^lib\/look\.ts$/, /^scripts\/(name-fit|preflight)\.ts$/];
const WIDTHS = [320, 360, 390, 430, 480, 700, 768, 1024, 1280];
const [LOW, TALL] = [450, 1600];

/** The picture's height with the full name and as the page is, and whether the name is small then. */
async function look(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  return page.evaluate(() => {
    const main = document.querySelector("main")!;
    const picture = () => document.querySelector("[data-finished] canvas")!.getBoundingClientRect().height;
    main.setAttribute("data-small", "false");
    const full = picture();
    main.setAttribute("data-small", "true");
    return { full, own: picture(), small: getComputedStyle(document.querySelector("h1")!).rotate === "none" };
  });
}

async function measure(page: Page, width: number) {
  const most = (await look(page, width, TALL)).full;
  let [low, high] = [LOW, TALL]; // the full name costs something at the one and nothing at the other
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if ((await look(page, width, middle)).full < most - 0.1) low = middle;
    else high = middle;
  }
  const faults = [];
  for (const height of [LOW, 568, 664, low - 1, low, high, high + 1, high + 200]) {
    const { full, own, small } = await look(page, width, height);
    if (small !== height < high) faults.push(`${small ? "small" : "full"} at ${height}`);
    if (own < full) faults.push(`the small name makes the picture smaller at ${height}`);
  }
  return { faults, line: `${width} px wide: small below ${high} px, where the picture is ${Math.round(most)} px high` };
}

async function main() {
  if (!applies((file) => PATHS.some((path) => path.test(file)))) return console.log("Skipped: the branch changes no file that sizes the name or the picture.");

  const { url, child } = await devServer();
  try {
    const runs = [chromium, webkit].map(async (kind) => {
      const browser = await kind.launch({ executablePath: kind === chromium ? process.env.SHOT_BROWSER : undefined });
      try {
        const page = await browser.newPage({ reducedMotion: "reduce" });
        await openTwice(async () => {
          await page.goto(`${url}/screens?${new URLSearchParams({ state: "done", bare: "", look: '{"width":"full"}' })}`);
          await page.waitForSelector("[data-finished] canvas");
        });
        for (const width of WIDTHS) {
          const { faults, line } = await measure(page, width);
          console.log(`${faults.length ? `WRONG: ${faults.join(", ")}. ` : ""}${kind.name()}, ${line}`);
          if (faults.length) process.exitCode = 1;
        }
      } finally {
        await browser.close();
      }
    });
    await Promise.all(runs);
  } finally {
    child?.kill();
  }
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`name-fit: ${error instanceof Error ? error.message : error}`);
    process.exitCode = exitCode(error);
  });
