// The `arrive` line of .github/local-checks: fails when something on the finished screen jumps at the end of the sprite's way there, or when leaving that
// screen raises an error. It says so when the branch changes no file that moves either.
//
// The screens comparison takes stills with reduced motion, so it sees neither. This one plays /screens?state=waiting&arrive in three windows and takes the
// place of the picture, the save key, the site's name and the machine's sign in every frame. Then it leaves the finished screen by the site's name, a link
// that takes the screen apart without loading the page anew: at rest, during the arrival and during a jiggle. An error on the page fails either part.
//
// A busy machine skips frames, and then a smooth way looks like a jump. So such a play counts for nothing and is played again, as is one that was left at
// another moment than it should be. After TRIES of them it exits with 2, which says nothing about the page. When something is wrong it exits with 1.
//
// It uses the server that .dev-url names, or starts one when none answers.
import { type Browser, chromium, type Page } from "playwright-core";
import { applies, devServer } from "./outline-check.ts";
import { CouldNotRunError, exitCode, openTwice } from "./preflight.ts";

const PATHS = [/^app\/(machine|lineup)\/(?!.*\.test\.)/, /^app\/(globals\.css|sprite-screen\.tsx|screens\/(page|states|tuner)\.tsx)$/, /^lib\/(look|scene|sprite-size|sticker)\.ts$/, /^scripts\/(arrive|outline-check|preflight)\.ts$/];

/** Whether a change to this file can change how the sprite arrives, or how its screen is left. */
export const counts = (file: string) => PATHS.some((path) => path.test(file));

const WINDOWS = [
  { width: 390, height: 664 },
  { width: 320, height: 568 },
  { width: 1280, height: 800 },
];
/** How far something may move from one frame to the next near the end of the travel or after it, in pixels. */
const MOST_STEP = 4;
/** Where "near the end" starts, in milliseconds before it. The way slows down, so by then its own steps are under the limit even with one frame skipped. */
const NEAR = 50;
/** The longest time between two frames that count, in milliseconds: one skipped. */
const MOST_GAP = 35;
const TRIES = 5;

type Box = { left: number; top: number; right: number; bottom: number };
/** A frame of the arrival, so many milliseconds after its first. */
export type Frame = { time: number; /** Whether the machine still travels. */ travels: boolean; boxes: Record<string, Box> };
type Step = { name: string; step: number; /** From the end of the travel. */ time: number };

/** Each thing's largest step from shortly before the end of the travel on, and the longest time between two of those frames. */
export function steps(frames: Frame[]): { most: Step[]; gap: number } {
  const last = frames.findLastIndex(({ travels }) => travels);
  if (last < 0 || last === frames.length - 1) throw new Error("the machine doesn't travel to the finished screen, or never gets there");
  const end = frames[last + 1].time;
  const late = frames.slice(Math.max(frames.findIndex(({ time }) => time >= end - NEAR) - 1, 0));
  const pairs = late.slice(1).map((now, i) => ({ now, before: late[i] }));
  const most = Object.keys(late[0].boxes).map((name) =>
    pairs
      .map(({ now, before }) => ({ name, time: now.time - end, step: Math.max(...(["left", "top", "right", "bottom"] as const).map((side) => Math.abs(now.boxes[name][side] - before.boxes[name][side]))) }))
      .reduce((a, b) => (b.step > a.step ? b : a)),
  );
  return { most, gap: Math.max(...pairs.map(({ now, before }) => now.time - before.time)) };
}

/** The steps that are too large. */
export const jumps = (most: Step[]) => most.filter(({ step }) => step > MOST_STEP);

const address = (url: string, query: Record<string, string>, look = {}) => `${url}/screens?${new URLSearchParams({ ...query, bare: "", look: JSON.stringify({ width: "full", ...look }) })}`;

/** What a new page gives, or undefined after printing its errors when it raised any. Then whatever else went wrong came from those. */
async function visit<T>(browser: Browser, viewport: (typeof WINDOWS)[number], when: string, run: (page: Page) => Promise<T>): Promise<T | undefined> {
  const page = await browser.newPage({ viewport });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const [result] = await Promise.allSettled([run(page)]);
    if (errors.length) return void errors.forEach((error) => console.log(`ERROR ${when}: ${error}`));
    if (result.status === "rejected") throw result.reason;
    return result.value;
  } finally {
    await page.close();
  }
}

/** How long an arrival may take from the opened page on, in milliseconds. It takes about 7 seconds. */
const LIMIT = 30_000;

/** Every frame from the start of the travel until a moment after the last control is in. Fails when something watched is gone, or when that never comes. */
const record = (page: Page) =>
  page.evaluate(
    (limit) =>
      new Promise<Frame[]>((done, fail) => {
        setTimeout(() => fail(new Error("the finished screen never comes to rest")), limit);
        const frames: Frame[] = [];
        let [began, over] = [0, 0];
        const box = (selector: string, slides = false): Box => {
          const element = document.querySelector(selector);
          if (!element) throw new Error(`${selector} is gone during the arrival`);
          const { left, top, right, bottom } = element.getBoundingClientRect();
          // The save key slides in on purpose, also after the travel. Its place is the one without that.
          const { e, f } = slides ? new DOMMatrix(getComputedStyle(element).transform) : { e: 0, f: 0 };
          return { left: left - e, top: top - f, right: right - e, bottom: bottom - f };
        };
        const take = (now: number) => {
          const machine = document.querySelector("[data-machine]");
          const arrives = machine?.getAttribute("data-stage") === "arrive";
          if (arrives) began ||= now;
          else if (began) over ||= now;
          if (began)
            frames.push({
              time: now - began,
              travels: !!machine?.getAnimations().some((animation) => !(animation instanceof CSSAnimation || animation instanceof CSSTransition)),
              boxes: { "the picture": box("[data-finished] canvas"), "the save key": box("a[download]", true), "the site's name": box("h1"), "the machine's sign": box("[data-machine] > :first-child") },
            });
          if (over && now - over > 300) done(frames);
          else requestAnimationFrame(look);
        };
        const look = (now: number) => {
          try {
            take(now);
          } catch (error) {
            fail(error); // or the promise would never end
          }
        };
        requestAnimationFrame(look);
      }),
    LIMIT,
  );

/** Plays the arrival in one window, until its frames are close enough to each other. */
async function arrive(browser: Browser, url: string, viewport: (typeof WINDOWS)[number]): Promise<boolean> {
  const where = `${viewport.width} x ${viewport.height}`;
  for (let i = 1; i <= TRIES; i++) {
    const frames = await visit(browser, viewport, `during the arrival at ${where}`, async (page) => {
      await openTwice(() => page.goto(address(url, { state: "waiting", arrive: "" })));
      return record(page);
    });
    if (!frames) return false;
    const { most, gap } = steps(frames);
    if (gap > MOST_GAP) {
      console.log(`${where}: doesn't count, ${Math.round(gap)} ms between two frames`);
      continue;
    }
    const wrong = jumps(most);
    for (const { name, step, time } of wrong) console.log(`JUMPS at ${where}: ${name} moves ${step.toFixed(1)} px in one frame, ${Math.round(time)} ms from the end of the travel`);
    if (!wrong.length) console.log(`${where}: no step over ${MOST_STEP} px. The largest: ${most.map(({ name, step }) => `${name} ${step.toFixed(1)}`).join(", ")}`);
    return !wrong.length;
  }
  throw new CouldNotRunError(`could not run: the frames were too far apart ${TRIES} times`);
}

/** What the finished screen did when it was last there. */
type Moment = { stage: string | null; /** Milliseconds since something was drawn on its picture. */ drawn: number };
declare global {
  interface Window {
    left?: Moment;
  }
}

/** Keeps `window.left` up to date while the finished screen is there. */
function watch() {
  let drawn = 0;
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...how: unknown[]) {
    if (this.canvas.closest("[data-finished]")) drawn = performance.now();
    return (draw as (...how: unknown[]) => void).apply(this, how);
  } as typeof draw;
  const look = () => {
    if (document.querySelector("[data-finished]")) window.left = { stage: document.querySelector("[data-machine]")!.getAttribute("data-stage"), drawn: performance.now() - drawn };
    requestAnimationFrame(look);
  };
  look();
}

/** Milliseconds. A picture that was drawn so lately is still moving. */
const MOVES = 100;
/** The moments to leave at. The arrival and the jiggle are made so long that the page is gone before they end. */
const LEAVES: { when: string; query: Record<string, string>; look: Record<string, number>; is: (moment: Moment) => boolean }[] = [
  { when: "at rest", query: { state: "done" }, look: { jiggleAfter: 60_000 }, is: ({ stage, drawn }) => !stage && drawn > MOVES },
  { when: "during the arrival", query: { state: "waiting", arrive: "" }, look: { travel: 10_000 }, is: ({ stage }) => stage === "arrive" },
  { when: "during a jiggle", query: { state: "done" }, look: { jiggleAfter: 1500, jiggleTime: 10_000 }, is: ({ stage, drawn }) => !stage && drawn < MOVES },
];

/** Leaves the finished screen at one of these moments, until it was gone at that moment. */
async function leave(browser: Browser, url: string, { when, query, look, is }: (typeof LEAVES)[number]): Promise<boolean> {
  for (let i = 1; i <= TRIES; i++) {
    const moment = await visit(browser, WINDOWS[0], `on leaving ${when}`, async (page) => {
      await page.addInitScript(watch);
      await openTwice(() => page.goto(address(url, query, look)));
      // Its files are made once all of it is there. An arrival makes them after its end.
      await page.waitForSelector("arrive" in query ? "[data-stage=arrive]" : "[data-finished] ~ * a[download][aria-disabled=false]");
      await page.waitForTimeout(when === "during a jiggle" ? 2000 : 500);
      await page.evaluate(() => document.querySelector<HTMLElement>("h1 a")!.click()); // a real press waits until the name holds still
      await page.waitForFunction(() => !document.querySelector("[data-finished]"));
      await page.waitForTimeout(500); // for an error that comes a little later
      return page.evaluate(() => window.left ?? null); // none when the press loaded the page anew
    });
    if (moment === undefined) return false;
    if (moment && is(moment)) return console.log(`Left ${when}: no error`), true;
    console.log(`Left ${when}: doesn't count, the page went at another moment or was loaded anew`);
  }
  throw new CouldNotRunError(`could not run: the page never went ${when}, ${TRIES} times`);
}

async function main() {
  if (!applies(counts)) return console.log("Skipped: the branch changes no file that moves the finished screen.");

  const { url, child } = await devServer();
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.SHOT_BROWSER });
    const results = [];
    for (const one of WINDOWS) results.push(await arrive(browser, url, one)); // one at a time, so that no frame is skipped for another window
    for (const one of LEAVES) results.push(await leave(browser, url, one));
    if (results.includes(false)) process.exitCode = 1;
  } finally {
    await browser?.close();
    child?.kill();
  }
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`arrive: ${error instanceof Error ? error.message : error}`);
    process.exitCode = exitCode(error);
  });
