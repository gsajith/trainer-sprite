// The `outline` line of .github/local-checks: fails when the white outline of the home page's examples isn't as
// wide on every side, and says so when the branch changes no file that draws it.
//
// The screens comparison compares with main, so it can't tell that main is wrong. This one measures: on
// /screens?state=empty it paints the sprites black and everything but their outline green, then counts the white
// between the two. It covers scales of 1, 1.5, 2 and 3. In between, a side can differ by a screen pixel, which is accepted (#182).
//
// It uses the server that .dev-url names, or starts one when none answers.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";
import sharp from "sharp";

const PATHS = [/^app\/.*\.css$/, /^app\/lineup\/edge\.tsx$/, /^app\/machine\/input\.tsx$/, /^lib\/(look|sprite-size|sticker)\.ts$/, /^public\/examples\/.*\.png$/, /^scripts\/outline-check\.ts$/];

/** Whether a change to this file can move or resize the outline. */
export const counts = (file: string) => PATHS.some((path) => path.test(file));

/** A window's width and its screen's scale. The odd width puts the machine on half a pixel. 3 is a phone's. */
const SCREENS = [[1280, 1], [1281, 1], [1280, 1.5], [1281, 1.5], [1280, 2], [1281, 2], [390, 3]];

const PAINT = `
  * { color: #0f0 !important; background: #0f0 !important; border-color: #0f0 !important; box-shadow: none !important; }
  *::before, *::after { visibility: hidden !important; }
  svg { visibility: hidden !important; } /* the dashes of the empty spot */
  [data-example] [class*="photo"] { visibility: hidden !important; }
  [data-example]:not([data-measured]) { visibility: hidden !important; } /* a sprite can reach over the example beside it */
  [data-example] img { background: none !important; }
  [data-example] img[data-shadow] { filter: none !important; }
  [data-example] img[data-shadow] + img { filter: brightness(0) !important; }
`;

type Picture = { data: Uint8Array; width: number; height: number };

/** How much further the white reaches than the black on each side of a painted picture, three values for each pixel. */
export function whiteBeside({ data, width, height }: Picture) {
  const reach = (is: (pixel: number) => boolean) => {
    const [xs, ys] = [new Set<number>(), new Set<number>()];
    for (let i = 0; i < width * height; i++) {
      if (!is(i * 3)) continue;
      xs.add(i % width);
      ys.add(Math.floor(i / width));
    }
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  };
  const white = reach((pixel) => data[pixel] > 128);
  const black = reach((pixel) => data[pixel] <= 128 && data[pixel + 1] <= 128);
  return { left: black.left - white.left, right: white.right - black.right, top: black.top - white.top, bottom: white.bottom - black.bottom };
}

/** Each example's outline on one screen, as lines to print, and whether all are even. */
async function measure(url: string, width: number, scale: number) {
  // A real scale: an emulated deviceScaleFactor rounds positions to whole CSS pixels, and draws a 2x screen a pixel off.
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SHOT_BROWSER, args: [`--force-device-scale-factor=${scale}`, `--window-size=${width},900`] });
  try {
    const page = await (await browser.newContext({ viewport: null, reducedMotion: "reduce" })).newPage();
    await page.goto(`${url}/screens?${new URLSearchParams({ state: "empty", bare: "", look: '{"width":"full"}' })}`);
    // The outlines are drawn in the browser, each once its sprite is there.
    await page.waitForFunction(() => {
      const shown = [...document.querySelectorAll("[data-example]")].filter((example) => example.checkVisibility({ visibilityProperty: true }));
      return shown.length > 0 && shown.every((example) => example.querySelector<HTMLImageElement>("img[data-shadow]")?.complete);
    });
    await page.evaluate(() => document.fonts.ready);
    const real = await page.evaluate(() => ({ scale: devicePixelRatio, width: innerWidth }));
    if (real.scale !== scale || real.width !== width) throw new Error(`the browser opened ${real.width} px at ${real.scale}x`);
    await page.addStyleTag({ content: PAINT });

    const results = [];
    for (const example of await page.locator("[data-example]").all()) {
      await page.evaluate(() => document.querySelector("[data-measured]")?.removeAttribute("data-measured"));
      await example.evaluate((example) => example.setAttribute("data-measured", ""));
      if (!(await example.isVisible())) continue;
      const edge = example.locator("img[data-shadow]");
      const art = await edge.evaluate((edge) => {
        const sprite = edge.nextElementSibling as HTMLImageElement;
        return (sprite.getBoundingClientRect().width / sprite.naturalWidth) * Number(getComputedStyle(edge).getPropertyValue("--edge"));
      });
      const box = (await edge.boundingBox())!;
      const clip = { x: Math.floor(box.x) - 4, y: Math.floor(box.y) - 4, width: Math.ceil(box.width) + 8, height: Math.ceil(box.height) + 8 };
      const { data, info } = await sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const sides = whiteBeside({ data, width: info.width, height: info.height });
      const want = Math.round(art * scale * 100) / 100;
      const even = Object.values(sides).every((side) => side === want);
      results.push({ even, line: `${even ? "even" : "UNEVEN"}: ${width} px at ${scale}x, ${Object.entries(sides).map(([side, white]) => `${side} ${white}`).join(", ")}, one art pixel is ${want}` });
    }
    return results;
  } finally {
    await browser.close();
  }
}

/** The server that .dev-url names, or one of its own, whose `child` the caller stops. */
export async function devServer(): Promise<{ url: string; child?: ChildProcess }> {
  const answering = async () => {
    const url = existsSync(".dev-url") ? readFileSync(".dev-url", "utf8").trim() : "";
    return url && (await fetch(url).catch(() => null)) ? url : undefined;
  };
  const running = await answering();
  if (running) return { url: running };
  const child = spawn(process.execPath, ["scripts/dev.mjs"], { stdio: "ignore" });
  for (let waited = 0; waited < 60_000 && child.exitCode === null; waited += 500) {
    await sleep(500);
    const url = await answering();
    if (url) return { url, child };
  }
  child.kill();
  throw new Error("the dev server didn't start: npm run dev says why");
}

/** Whether this folder changes a file that counts. `--always` on the command line says yes without looking. */
export function applies(counts: (file: string) => boolean): boolean {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  // --no-renames, so a file that moved away still counts.
  return process.argv.includes("--always") || git("diff", "--name-only", "--no-renames", git("merge-base", "origin/main", "HEAD")).split("\n").some(counts);
}

async function main() {
  if (!applies(counts)) return console.log("Skipped: the branch changes no CSS or outline file.");

  const { url, child } = await devServer();
  try {
    const results = (await Promise.all(SCREENS.map(([width, scale]) => measure(url, width, scale)))).flat();
    for (const { line } of results) console.log(line);
    if (results.some(({ even }) => !even)) process.exitCode = 1;
  } finally {
    child?.kill();
  }
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`outline: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
