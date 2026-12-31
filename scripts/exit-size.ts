// `npm run exit-size -- <address>`: fails when a visitor who leaves the home page at once would leave no recording. A browser takes at
// most 65,536 bytes from a page that closes, and refuses more without an error anywhere. Nearly all of the upload is this site's CSS, so it grows with it.
//
// The page has to be a production build with NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN set, to a made-up key, or the recorder isn't in it.
// This opens it, leaves before the recorder has sent anything and asks the browser itself whether it took the upload.
import { chromium } from "playwright-core";

/** In bytes. Below what a browser takes, so that this fails while visits are still recorded. */
const MOST = 60_000;
/** The page's CSS alone is more than this, so a smaller upload lacks the picture of the page. */
const LEAST = 10_000;

/** One upload that the page handed to the browser on its way out, and the browser's answer. */
export type Upload = { size: number; taken: boolean };

/** What is wrong with the uploads of a page that was left, or nothing. PostHog splits an upload that was refused and tries again, so one refusal is enough. */
export function problem(uploads: Upload[]): string | undefined {
  const size = uploads.reduce((sum, upload) => sum + upload.size, 0);
  if (uploads.some(({ taken }) => !taken)) return "the browser refused an upload";
  if (size < LEAST) return "the page left no recording: does the build have a key?";
  if (size > MOST) return `over ${MOST} bytes, and a browser takes 65536 at most`;
}

async function leave(site: string): Promise<Upload[]> {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SHOT_BROWSER });
  try {
    // PostHog leaves out browsers that a script drives, and knows them by these three.
    const context = await browser.newContext({ userAgent: "Mozilla/5.0 Chrome/159.0.0.0" });
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false });
      Object.defineProperty(Navigator.prototype, "userAgentData", { get: () => undefined });
      // Only listens: the browser gets the upload, and the page gets the browser's answer.
      const real = Navigator.prototype.sendBeacon;
      Navigator.prototype.sendBeacon = function (address, body) {
        const taken = real.call(this, address, body);
        localStorage.uploads = JSON.stringify([...JSON.parse(localStorage.uploads ?? "[]"), { size: (body as Blob).size, taken }]);
        return taken;
      };
    });
    // The project's settings, which PostHog has none of for a made-up key.
    await context.route("**/relay/array/**", (route) => route.fulfill({ json: { sessionRecording: { endpoint: "/s/" }, supportedCompression: ["gzip", "gzip-js"], hasFeatureFlags: false } }));

    const page = await context.newPage();
    const early: string[] = [];
    // The page view goes out at once, with about 1 KB. The recording has to wait until the page is left.
    page.on("request", (request) => request.method() === "POST" && !/\/relay\/e\b/.test(request.url()) && early.push(request.url()));
    await page.goto(site);
    await page.waitForFunction(() => "__PosthogExtensions__" in window, undefined, { timeout: 15_000 }).catch(() => {
      throw new Error("the recorder didn't load: was the site built with a key?");
    });
    await page.waitForTimeout(3000); // it has the whole page by then, and sends no recording while nobody touches it
    if (early.length) throw new Error("the page sent a recording before it was left, so this measured nothing");
    await page.goto("about:blank");
    await page.goto(new URL("/icon1.png", site).href); // a page of the site without the recorder, to read what was noted
    return JSON.parse(await page.evaluate(() => localStorage.uploads ?? "[]"));
  } finally {
    await browser.close();
  }
}

async function main() {
  const site = process.argv[2];
  if (!site) throw new Error("which site? npm run exit-size -- http://localhost:3111");
  const uploads = await leave(site);
  const wrong = problem(uploads);
  console.log(`${wrong ? "FAIL" : "ok"}: ${uploads.map(({ size, taken }) => `${size} bytes ${taken ? "taken" : "refused"}`).join(", ") || "no upload"}${wrong ? `. ${wrong}` : ""}`);
  if (wrong) process.exitCode = 1;
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`exit-size: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
