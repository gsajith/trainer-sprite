// The `sprite-fit` line of .github/local-checks: fails when a large group's sprite doesn't fit where it is shown, and
// says so when the branch changes no file that sizes it.
//
// The screens comparison compares with main, so it can't tell that main is wrong. This one measures every state of
// /screens that shows a sprite, at eight widths and three scales. Each sprite has to be inside its box, with square
// pixels that are whole pixels of the screen or smoothed. The New photo key may not lie on it, and the page may not scroll sideways.
//
// It exits with 1 when a sprite doesn't fit, and with 2 when a page didn't open, twice: that says nothing about the sprites.
//
// It uses the server that .dev-url names, or starts one when none answers.
import { chromium, type Page } from "playwright-core";
import { applies, devServer } from "./outline-check.ts";
import { exitCode, openTwice } from "./preflight.ts";

const PATHS = [/^app\/.*\.css$/, /^lib\/sprite-size\.ts$/, /^app\/machine\/output\.tsx$/, /^app\/account\/account-view\.tsx$/, /^scripts\/(sprite-fit|preflight)\.ts$/];

/** Whether a change to this file can move or resize a sprite. */
export const counts = (file: string) => PATHS.some((path) => path.test(file));

/** Group sprites of /screens (lib/fake-sprite.ts) and their sizes, because for a name it doesn't know the page shows one person's. */
const SHAPES = { "large-wide": "256 x 128", "large-square": "192 x 192", "large-tall": "128 x 192", "large-upright": "160 x 192" };
const WIDTHS = [320, 360, 390, 414, 480, 768, 1280, 1920];
const SCALES = [1, 2, 3];
const AT_ONCE = 6;
/** Faults that main has, which don't fail the check. Take a line out with the change that fixes it: the check fails until then. */
const KNOWN = [
  // Beside the photo, 160 columns are just too many for whole pixels, and only a sprite wider than 160 is smoothed there.
  ...["done", "done-low", "done-copies", "done-before", "guest-done", "member-done"].map((state) => `${state}/large-upright at 320 px, 1x: one of its pixels is 0.92 of the screen's, without smoothing`),
];

type Box = { left: number; right: number; top: number; bottom: number };
/** In CSS pixels. `art` is the width and height of one of the sprite's pixels. */
export type Fit = { sprite: Box; room: Box; art: { width: number; height: number }; smooth: boolean; scrolls: boolean; /** The New photo key, where there is one. */ key?: Box; /** In the sprite's own pixels. */ size: string };

/** What is wrong with a sprite on a screen of this scale. */
export function faults({ sprite, room, art, smooth, scrolls, key }: Fit, scale: number): string[] {
  const near = 0.02; // the browser keeps lengths in steps of 1/64 pixel
  const dots = art.width * scale;
  const out = Math.max(room.left - sprite.left, sprite.right - room.right, room.top - sprite.top, sprite.bottom - room.bottom);
  const over = key ? Math.min(key.right - sprite.left, sprite.right - key.left, key.bottom - sprite.top, sprite.bottom - key.top) : 0;
  return [
    out > near && `it is ${out.toFixed(1)} px outside its box`,
    Math.abs(art.width - art.height) > near && `its pixels aren't square, ${art.width.toFixed(2)} x ${art.height.toFixed(2)}`,
    !smooth && Math.abs(dots - Math.round(dots)) > near && `one of its pixels is ${dots.toFixed(2)} of the screen's, without smoothing`,
    over > near && `the New photo key lies ${over.toFixed(1)} px over it`,
    scrolls && "the page scrolls sideways",
  ].filter((fault) => fault !== false);
}

/** The sprite of the state that is open, once it has come to rest. */
async function measure(page: Page): Promise<Fit> {
  let last = "";
  for (let i = 0; i < 50; i++) {
    const fit = await page.evaluate((): Fit => {
      const view = document.querySelector("[data-view]")!;
      const box = (element: Element) => {
        const { left, right, top, bottom } = element.getBoundingClientRect();
        return { left, right, top, bottom };
      };
      const canvas = document.querySelector<HTMLCanvasElement>("[data-screen] canvas[aria-label='Trainer sprite']");
      const listed = document.querySelector<HTMLImageElement>("li img");
      const shown = canvas ?? listed ?? document.querySelector<HTMLImageElement>("img[alt='Trainer sprite']")!;
      const sprite = box(shown);
      const [columns, rows] = canvas ? [canvas.width, canvas.height] : [(shown as HTMLImageElement).naturalWidth, (shown as HTMLImageElement).naturalHeight];
      const art = { width: (sprite.right - sprite.left) / columns, height: (sprite.bottom - sprite.top) / rows };
      let room: Box;
      let size = `${columns} x ${rows}`;
      if (canvas) {
        room = box(canvas.parentElement!);
        // Its box can grow with it, so nothing around that may be narrower either, up to the window.
        for (let around = canvas.parentElement!; around !== view; around = around.parentElement!) {
          const { left, right } = box(around.parentElement!);
          room = { ...room, left: Math.max(room.left, left), right: Math.min(room.right, right) };
        }
        const { style } = canvas.closest<HTMLElement>("[data-screen]")!; // the canvas has the outline and the shadow too
        size = `${style.getPropertyValue("--columns")} x ${style.getPropertyValue("--rows")}`;
        // The shadow falls to the right and down. The canvas keeps as much room for it on the other two sides, which stays clear.
        sprite.left += 2 * art.width;
        sprite.top += 2 * art.height;
      } else if (listed) {
        // The account's list gives each sprite 160 by 160, in line with the bottom of the others.
        const list = box(listed.closest("ul")!);
        room = { left: Math.max(list.left, sprite.right - 160), right: Math.min(list.right, sprite.left + 160), top: sprite.bottom - 160, bottom: list.bottom };
      } else room = { ...box(view), top: document.querySelector("h1")!.getBoundingClientRect().bottom, bottom: Infinity };
      const button = [...document.querySelectorAll("[data-screen] button")].find((one) => one.textContent?.includes("New photo"));
      return { key: button && box(button), sprite, room, art, smooth: getComputedStyle(shown).imageRendering === "auto", scrolls: view.scrollWidth > view.clientWidth, size };
    });
    const next = JSON.stringify(fit);
    if (next === last) return fit;
    last = next;
    await page.waitForTimeout(100);
  }
  throw new Error(`${page.url()} doesn't come to rest`);
}

/** Every sprite on a screen of this scale, as lines to print. */
async function measureAll(url: string, scale: number) {
  // A real scale: an emulated one alone rounds positions to whole CSS pixels.
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SHOT_BROWSER, args: [`--force-device-scale-factor=${scale}`] });
  try {
    const context = await browser.newContext({ deviceScaleFactor: scale, reducedMotion: "reduce" });
    const list = await context.newPage();
    await openTwice(() => list.goto(`${url}/screens`));
    const options = list.locator("select[aria-label=State] option");
    await options.first().waitFor({ state: "attached" });
    const states = await options.evaluateAll((options) => options.filter((option) => option.dataset.sprite === "true").map((option) => (option as HTMLOptionElement).value));
    if (!states.length) throw new Error("/screens has no state with a sprite");

    const results: { line: string; bad: boolean }[] = [];
    const jobs = Object.entries(SHAPES).flatMap(([sprite, size]) => states.map((state) => ({ sprite, size, state })));
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        const page = await context.newPage();
        for (let job = jobs.shift(); job; job = jobs.shift()) {
          const { sprite, size, state } = job;
          await openTwice(() => page.goto(`${url}/screens?${new URLSearchParams({ state, look: JSON.stringify({ width: "full", sprite }), bare: "" })}`));
          await page.waitForFunction(() => document.querySelector("[data-view]:not([hidden])") && [...document.images].every((image) => image.complete) && !document.querySelector("a[download][aria-disabled=true]"));
          for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: 800 });
            const fit = await measure(page);
            const what = `${state}/${sprite} at ${width} px, ${scale}x`;
            if (fit.size !== size) throw new Error(`${what}: the sprite is ${fit.size}, not ${size}`);
            const found = faults(fit, scale);
            results.push({ bad: !!found.length, line: `${what}: ${found.join(", ")}` });
          }
        }
      }),
    );
    return results;
  } finally {
    await browser.close();
  }
}

async function main() {
  if (!applies(counts)) return console.log("Skipped: the branch changes no file that sizes a sprite.");

  const { url, child } = await devServer();
  try {
    const results = (await Promise.all(SCALES.map((scale) => measureAll(url, scale)))).flat();
    const bad = results.filter(({ bad }) => bad).map(({ line }) => line);
    const [fresh, fixed] = [bad.filter((line) => !KNOWN.includes(line)), KNOWN.filter((line) => !bad.includes(line))];
    for (const line of bad) console.log(`${fresh.includes(line) ? "DOESN'T FIT" : "Known on main:"} ${line}`);
    for (const line of fixed) console.log(`Not seen any more, take it out of KNOWN in scripts/sprite-fit.ts: ${line}`);
    console.log(`${results.length} sprites measured, ${fresh.length} don't fit, ${bad.length - fresh.length} more are known`);
    if (fresh.length || fixed.length) process.exitCode = 1;
  } finally {
    child?.kill();
  }
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`sprite-fit: ${error instanceof Error ? error.message : error}`);
    process.exitCode = exitCode(error);
  });
