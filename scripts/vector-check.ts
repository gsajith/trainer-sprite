// The `vector` line of .github/local-checks: fails when a finished picture with buddies isn't the same as a PNG and as a vector, and says so when the
// branch changes no file that makes them.
//
// It opens a few arrangements of /screens, saves both files of each shape and scene, as a visitor does, and lets the browser draw the vector as large as
// the PNG. The photo is left out, because it can't be saved as a vector. The sprite and the buddies
// are made up here, so the server's settings change nothing, and no other site is asked.
//
// It needs Chromium in Playwright's cache. It uses the server that .dev-url names, or starts one when none answers.
import { readFile } from "node:fs/promises";
import { type BrowserContext, chromium, type Page } from "playwright-core";
import sharp from "sharp";
import { applies, devServer } from "./outline-check.ts";
import { exitCode, openTwice } from "./preflight.ts";

const PATHS = [/^app\/machine\/(output|picture|backdrops|buddy|saving)\.tsx?$/, /^app\/lineup\/meadow\/.*\.png$/, /^app\/screens\/(page|states)\.tsx$/, /^lib\/(creatures|palette|png|scene|sticker)\.ts$/, /^scripts\/(vector-check|outline-check|preflight)\.ts$/];

/** States of /screens with this many buddies: one with larger pixels than the sprite's, three beside each other, and six that overlap. */
const ARRANGEMENTS = { "done-buddy-uneven": 1, "done-buddies-three": 3, "done-buddies-six": 6 };
/** The tall one comes last, because it is open at first and only another shape places everybody anew. Until then it matters whose picture loaded first. */
const SHAPES = ["Square picture", "Wide picture", "Tall picture"];
/** How often "Next scene" is pressed for each one, from the photo. The night has the same meadow as the day. */
const SCENES = { meadow: 1, color: 2, clear: 1 };

/** How far a channel of 255 may differ. The browser and lib/sticker.ts round a color under the shadow in their own ways. */
const NOISE = 1;
/** What main gets wrong (#308), which has to differ until that is fixed. A clear picture longer than 1600 pixels is scaled down to that. Its pixels then
 * have edges between two of the file's, and the PNG and the browser can round those apart. */
const KNOWN = ["done-buddies-three, wide picture, clear", "done-buddies-six, wide picture, clear"];

/** An uneven blob of many colors, in a size of its own for each creature. 0 is the sprite. */
async function figure(id: number) {
  const [width, height] = id ? [40 + ((id * 7) % 50), 36 + ((id * 11) % 50)] : [44, 78];
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const away = ((x + 0.5) / width - 0.5) ** 2 + ((y + 0.5) / height - 0.5) ** 2;
      if (away < 0.2 + 0.05 * Math.sin(x * id + y)) data.set([(x * 37 + id * 50) % 256, (y * 23) % 256, ((x + y) * 11 + id) % 256, 255], (y * width + x) * 4);
    }
  return (await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer()).toString("base64");
}

/** Runs in the page before its own code. The editor fetches the sprite, whose address holds the picture itself, and the buddies, from the collection that the server names or as the
 * sprite's address with a creature's number behind it. It is given the made-up ones. */
function swap() {
  const real = window.fetch;
  window.fetch = async (from, more) => {
    const { origin, protocol, href } = new URL(String(from), location.href);
    const id = protocol === "data:" ? href.startsWith("data:image/png") && (href.match(/#\D*(\d+)$/)?.[1] ?? "0") : origin !== location.origin && href.match(/(\d+)\.\w+$/)?.[1];
    if (!id) return real(from, more);
    return real(`data:image/png;base64,${await (window as unknown as { figure: (id: number) => Promise<string> }).figure(Number(id))}`);
  };
}

/** Presses the key for one of the two files, once the file is there. */
async function saved(page: Page, kind: "png" | "svg") {
  const [file] = await Promise.all([page.waitForEvent("download"), page.click(`a[download="spritebooth.${kind}"][aria-disabled=false]`)]);
  return (await readFile(await file.path())).toString("base64");
}

/** The PNG's size, and how many pixels differ when the browser draws both files on green, which no made-up picture has. */
const compare = (page: Page, png: string, svg: string) =>
  page.evaluate(
    async ([png, svg, noise]) => {
      const load = async (src: string) => {
        const image = Object.assign(new Image(), { src });
        await image.decode();
        return image;
      };
      const [one, other] = await Promise.all([load(`data:image/png;base64,${png}`), load(`data:image/svg+xml;base64,${svg}`)]);
      const { naturalWidth: width, naturalHeight: height } = one;
      const [a, b] = [one, other].map((image) => {
        const context = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d")!;
        context.fillStyle = "#0f0";
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        return context.getImageData(0, 0, width, height).data;
      });
      let differing = 0;
      for (let i = 0; i < a.length; i += 4) if ([0, 1, 2].some((channel) => Math.abs(a[i + channel] - b[i + channel]) > noise)) differing++;
      return { width, height, differing };
    },
    [png, svg, NOISE] as const,
  );

async function measure(context: BrowserContext, url: string, state: string, buddies: number) {
  const [page, paper] = [await context.newPage(), await context.newPage()];
  await openTwice(async () => {
    await page.goto(`${url}/screens?${new URLSearchParams({ state, bare: "" })}`);
    await page.waitForSelector('a[download="spritebooth.png"][aria-disabled=false]');
  });
  const label = await page.getAttribute("[data-finished] canvas[role=img]", "aria-label");
  if (!label?.includes(` and ${buddies} `)) throw new Error(`${state} doesn't show ${buddies} of the buddies`);

  const results = [];
  for (const shape of SHAPES) {
    await page.getByLabel(shape).click();
    for (const [scene, presses] of Object.entries(SCENES)) {
      for (let i = 0; i < presses; i++) await page.getByLabel("Next scene").click();
      const { width, height, differing } = await compare(paper, await saved(page, "png"), await saved(page, "svg"));
      const name = `${state}, ${shape.toLowerCase()}, ${scene}`;
      const known = KNOWN.includes(name);
      const verdict = known ? (differing ? "known" : "MATCHES, so take it out of KNOWN") : differing ? "DIFFERS" : "same";
      results.push({ ok: known === differing > 0, line: `${verdict}: ${name}, ${width} x ${height}, ${differing} pixels differ` });
    }
    await page.getByLabel("Next scene").click(); // the photo again
  }
  return results;
}

async function main() {
  if (!applies((file) => PATHS.some((path) => path.test(file)))) return console.log("Skipped: the branch changes no file that makes the PNG or the vector.");

  const { url, child } = await devServer();
  try {
    const browser = await chromium.launch({ executablePath: process.env.SHOT_BROWSER });
    try {
      const context = await browser.newContext({ viewport: { width: 1000, height: 1000 }, reducedMotion: "reduce" });
      await context.exposeFunction("figure", figure);
      await context.addInitScript(swap);
      await context.route((to) => to.protocol.startsWith("http") && to.origin !== new URL(url).origin, (route) => route.abort());
      const results = (await Promise.all(Object.entries(ARRANGEMENTS).map(([state, buddies]) => measure(context, url, state, buddies)))).flat();
      for (const { line } of results) console.log(line);
      if (results.some(({ ok }) => !ok)) process.exitCode = 1;
    } finally {
      await browser.close();
    }
  } finally {
    child?.kill();
  }
}

main().catch((error) => {
  console.error(`vector: ${error instanceof Error ? error.message : error}`);
  process.exitCode = exitCode(error);
});
