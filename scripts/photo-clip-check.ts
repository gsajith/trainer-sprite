// The `photo-clip` line of .github/local-checks: fails when the chosen photo shows outside the line round it, and says
// so when the branch changes no file that draws it.
//
// The screens comparison compares with main, so it can't tell that main is wrong. This one looks: on
// /screens?state=chosen it paints the line green and takes the spot with a red photo and with a cyan one. A pixel that
// differs holds some of the photo, so it has to be two thirds line, or have line further out on all four sides. A soft
// pixel of the line's round corner may also be half line, when the photo hardly shows in it.
//
// It needs Chromium and WebKit in Playwright's cache. It uses the server that .dev-url names, or starts one when none answers.
import { type BrowserType, chromium, webkit } from "playwright-core";
import sharp from "sharp";
import { applies, devServer } from "./outline-check.ts";

const PATHS = [/^app\/.*\.css$/, /^app\/machine\/chosen\.tsx$/, /^scripts\/photo-clip-check\.ts$/];

/** Whether a change to this file can move the photo or its line. */
export const counts = (file: string) => PATHS.some((path) => path.test(file));

/** A window's width and its screen's scale. */
const SCREENS = [[1280, 1], [390, 2], [1280, 2]];

/** How far a channel of 255 has to move to count, which one column of photo at a tenth of its strength does. */
const NOISE = 4;

/** How far a channel may move in a round corner's pixel that is only about half line: a sixteenth of the photo's strength. The
 * photo ends under the line, and a corner's soft pixels let that much through. With 12 or 13 of photo in one of them, WebKit
 * draws two thirds line on a Mac and less on Linux (#258). On a straight side the same is a whole column of photo. */
const FAINT = 16;

/** What a picture shows round the spot, and the radius of the line's outer edge, in the page's pixels. */
const MARGIN = 4;
const RADIUS = 14;

type Picture = { data: Uint8Array; width: number; height: number };

/** The pixels that hold some of the photo and are neither line nor inside it on every side, from two pictures of three values for each pixel that differ only in the photo's colour. `corner` is how far a round corner reaches into the picture. */
export function outside(red: Picture, cyan: Uint8Array, corner: number) {
  const { data, width, height } = red;
  /** Whether the pixel is mostly line: two thirds or more, because a round corner has few pixels that are all line. */
  const line = (x: number, y: number, least = 170) => {
    const i = (y * width + x) * 3;
    return data[i] < 255 - least && data[i + 1] > least && data[i + 2] < 255 - least;
  };
  const rows = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => x).filter((x) => line(x, y)));
  const columns = Array.from({ length: width }, (_, x) => Array.from({ length: height }, (_, y) => y).filter((y) => line(x, y)));
  const found: { x: number; y: number }[] = [];
  let photo = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      // Red to cyan takes red away and adds green and blue. Anything less on one of them is the line's own soft edge, which
      // a browser can draw a little differently the second time.
      const moved = Math.min(data[i] - cyan[i], cyan[i + 1] - data[i + 1], cyan[i + 2] - data[i + 2]);
      if (moved <= NOISE) continue;
      photo++;
      const inside = rows[y][0] < x && rows[y].at(-1)! > x && columns[x][0] < y && columns[x].at(-1)! > y;
      const soft = moved <= FAINT && Math.min(x, width - 1 - x) < corner && Math.min(y, height - 1 - y) < corner;
      if (!inside && !line(x, y, soft ? 127 : undefined)) found.push({ x, y });
    }
  }
  return { photo, found };
}

async function measure(type: BrowserType, url: string, width: number, scale: number) {
  // Chromium gets a real scale, as in outline-check.ts. WebKit only has the emulated one.
  const real = type === chromium;
  const browser = await type.launch({ headless: true, ...(real ? { executablePath: process.env.SHOT_BROWSER, args: [`--force-device-scale-factor=${scale}`, `--window-size=${width},900`] } : {}) });
  try {
    const context = await browser.newContext({ reducedMotion: "reduce", ...(real ? { viewport: null } : { viewport: { width, height: 900 }, deviceScaleFactor: scale }) });
    const page = await context.newPage();
    await page.goto(`${url}/screens?${new URLSearchParams({ state: "chosen", bare: "", look: '{"width":"full"}' })}`);
    const spot = page.locator("[data-photo]");
    await spot.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const shown = await page.evaluate(() => ({ scale: devicePixelRatio, width: innerWidth }));
    if (shown.scale !== scale || shown.width !== width) throw new Error(`the browser opened ${shown.width} px at ${shown.scale}x`);
    await page.addStyleTag({ content: "[data-photo] rect { stroke: #0f0 !important; } [data-photo] img { animation: none !important; transition: none !important; } [data-photo] ~ * button { visibility: hidden !important; }" }); // CHANGE lies over the line
    const box = (await spot.boundingBox())!;
    const clip = { x: Math.floor(box.x) - MARGIN, y: Math.floor(box.y) - MARGIN, width: Math.ceil(box.width) + 2 * MARGIN, height: Math.ceil(box.height) + 2 * MARGIN };
    const take = async (color: string) => {
      const png = await sharp({ create: { width: 400, height: 400, channels: 3, background: color } }).png().toBuffer();
      await spot.locator("img").evaluate(async (img: HTMLImageElement, src) => {
        img.src = src;
        await img.decode();
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      }, `data:image/png;base64,${png.toString("base64")}`);
      return sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    };
    const red = await take("#f00");
    const cyan = await take("#0ff");
    const { photo, found } = outside({ data: red.data, width: red.info.width, height: red.info.height }, cyan.data, (MARGIN + RADIUS) * scale);
    if (!photo) throw new Error("the photo's colour changed no pixel, so nothing was checked");
    const columns = [...new Set(found.map(({ x }) => x))];
    const where = found.length ? `${found.length} pixels of the photo outside the line, in columns ${columns.slice(0, 6).join(", ")} of ${red.info.width}` : "inside the line";
    return { ok: !found.length, line: `${found.length ? "OUTSIDE" : "inside"}: ${type.name()}, ${width} px at ${scale}x, spot ${box.width} px wide: ${where}` };
  } finally {
    await browser.close();
  }
}

async function main() {
  if (!applies(counts)) return console.log("Skipped: the branch changes no CSS or photo file.");

  const { url, child } = await devServer();
  try {
    const results = await Promise.all([chromium, webkit].flatMap((type) => SCREENS.map(([width, scale]) => measure(type, url, width, scale))));
    for (const { line } of results) console.log(line);
    if (results.some(({ ok }) => !ok)) process.exitCode = 1;
  } finally {
    child?.kill();
  }
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`photo-clip: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
