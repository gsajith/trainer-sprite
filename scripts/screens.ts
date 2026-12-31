// `npm run screens`: compares every state of /screens with main, pixel for pixel, and the files that the finished
// sprite's keys save, byte for byte. It takes this folder as it is, committed or not, and the commit of
// origin/main that the branch contains. The states that show a sprite are compared once more with each group sprite of
// /screens, such as `done/wide`. What only this folder has is taken twice, because a state that starts something by
// itself would differ at random for everybody after the merge.
// In this folder's states it also reads the texts: one that lies over a button or another text is a fault, and so is a
// state that shows no text beside the site's name and the headline.
// A state that doesn't settle is named with its size and its side, and the others are still compared.
// Exits 0 when all is equal, 1 when something differs, doesn't settle, doesn't hold still or has such a fault, and 2 when it couldn't compare.
//
//   npm run screens                    every state, as .github/local-checks runs it
//   npm run screens -- done sprite     only these states, for a quick look while you work, or `done/wide`
//   npm run screens -- --since <commit>
//                                      with that commit in place of main, and without skipping anything: what changed
//                                      since then, in a pull request whose list names the states it changes
//   npm run screens -- --always        even when the branch changes nothing a run reads, or an earlier pass still counts
//   npm run screens -- --shots <dir>   no comparison: this folder's picture of every state, for .github/look-shots
//
// A run of every state exits at once with 0, and says so, when this folder has no change to main in a file that it would read.
//
// A pass is noted in the git folder with its commit. The next run of every state relies on it, and names it, when nothing
// that it would read has changed since then, here or on main.
//
// A state that changes on purpose goes in scripts/screens-may-differ.txt. The pictures that differ are
// in .screens/, which git ignores: they stay out of the public repo.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { type Browser, chromium, errors, type Page } from "playwright-core";
import sharp from "sharp";
import { lookAt, overlaps, type Seen } from "./screen-text.ts";

const LIST = "scripts/screens-may-differ.txt";
const PICTURES = ".screens";
/** Not read by any run: documents, tests, tables, the Python functions and other scripts, except their JSON, which lib/ imports. Any file that isn't one of these counts as read. */
const UNREAD = [/\.md$/, /\.test\.tsx?$/, /^(docs|db|api|\.github|\.husky)\//, /^scripts\/(?!(screens|screens-may-differ|screen-text|dev|columns)\.\w+$|.*\.json$)/];
/** Stands for the saved files in the list and on the command line, beside the states. */
export const FILES = "saved-files";
/** Before local-check.sh's 25 minutes are over, because its alarm would leave the servers running. */
const LIMIT = 20 * 60_000;
/** How long a view can take to settle. Under a second is usual, and with more time a few states that hang use up the whole LIMIT. */
const SETTLES = 30_000;
const AT_ONCE = 6;
/** How many more times a picture that differs in a few pixels is taken on both sides. Any more pixels are a change. */
const AGAIN = 3;
const FEW = 100;
/** All that npm and Next.js need from this shell. The end of their log can land in a public comment, so they get no keys. */
const PASSED_ON = /^(PATH|HOME|USER|LANG|LC_\w+|TMPDIR|SSL_CERT_\w+|NODE_EXTRA_CA_CERTS|npm_config_\w+|(https?|no)_proxy)$/i;
/** How much later than the first the second picture of a new state is taken, longer than what starts by itself waits. */
const LATER = 1500;
/** Phones show two device pixels or more for one of the page's. Group sprites are taken at two of the sizes only, for the time it takes. */
export const SIZES = [
  { width: 320, height: 568, scale: 2 },
  { width: 390, height: 844, scale: 2, groups: true },
  { width: 390, height: 664, scale: 2 }, // the same phone with the browser's bars, where the site's name over a finished sprite is small
  { width: 844, height: 390, scale: 2 }, // a phone on its side
  { width: 1280, height: 800, scale: 1, groups: true },
] as { width: number; height: number; scale: number; groups?: boolean }[];
/** How a picture's name says its size: by the width, and with the height when a size before it is as wide. */
export const sizeName = (size: Size) => (SIZES.find(({ width }) => width === size.width) === size ? `${size.width}` : `${size.width}x${size.height}`);
const SCHEMES = ["light", "dark"] as const;
/** States that have no text of their own on purpose. */
const WORDLESS = ["chest", "chest-half", "chest-empty", "unavailable"]; // the chest is only a picture, and the last one says all in its headline
/** Overlaps made on purpose, as the check prints them after the picture's name, each with a reason. */
const ON_PURPOSE = [
  '"How to use coins" and the button "Throw a coin out of the treasure chest"', // beside the chest, over the empty corner of its box
];

type Side = { name: "before" | "branch"; /** In what it prints: main, a commit or the branch. */ called: string; folder: string; url: string; server: ChildProcess };
type Size = (typeof SIZES)[number];
type Scheme = (typeof SCHEMES)[number];

/** What /screens has: its states, those of them that show a sprite, and the group sprites it can show there. */
type Has = { states: string[]; sprites: string[]; shapes: string[] };

/** What a picture can be of: a state, or a state with a group sprite, such as `done/wide`. */
const views = ({ states, sprites, shapes }: Has) => [...states, ...sprites.flatMap((state) => shapes.map((shape) => `${state}/${shape}`))];

/** Whether a name in the list or on the command line stands for this view. A state's name stands for its group sprites too. */
const covers = (name: string, view: string) => view === name || view.startsWith(`${name}/`);

const names = (list: string) => list.split("\n").map((line) => line.replace(/#.*/, "").trim()).filter(Boolean);

/**
 * The states this branch may change: the lines of the list that main's list doesn't have. A line that main has too
 * is left over from a merged pull request, so a branch that changes the same state again gives the line a new reason.
 * `known` is everything a line can name.
 */
export function mayDiffer(ours: string, theirs: string, known: string[]): string[] {
  const old = theirs.split("\n").map((line) => line.trim());
  const allowed = names(ours.split("\n").filter((line) => !old.includes(line.trim())).join("\n"));
  const unknown = allowed.filter((name) => ![...known, FILES].includes(name));
  if (unknown.length) throw new Error(`${LIST} names states that don't exist: ${unknown.join(", ")}`);
  return allowed;
}

/** How many pixels differ between two pictures, and where, or undefined when every pixel is the same. */
export async function difference(a: Buffer, b: Buffer): Promise<{ pixels: number; where: string } | undefined> {
  if (a.equals(b)) return undefined;
  const [one, other] = await Promise.all([a, b].map((png) => sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  const { width, height } = one.info;
  if (width !== other.info.width || height !== other.info.height) return { pixels: Infinity, where: `${width} x ${height} before, ${other.info.width} x ${other.info.height} here` };
  let [pixels, left, top, right, bottom] = [0, width, height, 0, 0];
  for (let i = 0; i < width * height; i++) {
    if (one.data.readUInt32LE(i * 4) === other.data.readUInt32LE(i * 4)) continue;
    const [x, y] = [i % width, Math.floor(i / width)];
    pixels++;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  return pixels ? { pixels, where: `within ${right - left + 1} x ${bottom - top + 1} at ${left},${top}` } : undefined;
}

/** Whether a change to this file can change what a run finds. */
export const reads = (file: string) => !UNREAD.some((path) => path.test(file));

type Pass = { /** What passed. */ commit: string; /** The commit of main it was compared with. */ base: string };
const note = () => git("rev-parse", "--path-format=absolute", "--git-path", "screens-pass.json").trim();
const files = (list: string) => list.split("\0").filter((file) => file && reads(file));

/** Files that a run reads and that differ from this commit in the folder, committed or not. */
const changedSince = (commit: string) => files(git("diff", "--name-only", "--no-renames", "-z", commit) + git("ls-files", "-z", "--others", "--exclude-standard"));

/** The commit of the last pass when a run now would read the same files, here and on main. */
export function earlierPass(base: string): string | undefined {
  try {
    const pass = JSON.parse(readFileSync(note(), "utf8")) as Pass;
    return changedSince(pass.commit).length || files(git("diff", "--name-only", "--no-renames", "-z", pass.base, base)).length ? undefined : pass.commit;
  } catch {
    return undefined; // no pass yet, or a commit that git no longer has
  }
}

/** The commit that the folder is at, or undefined when it holds changes that no commit has. */
export const cleanCommit = () => (changedSince("HEAD").length ? undefined : git("rev-parse", "HEAD").trim());

export const notePass = (pass: Pass) => writeFileSync(note(), JSON.stringify(pass));

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 2 ** 28, stdio: ["ignore", "pipe", "pipe"] });

/** What git holds in this folder, with the changes and new files that aren't committed yet. What git ignores, such as .env.local, stays here. */
function copyBranch(folder: string) {
  for (const file of new Set(git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0")))
    if (file && existsSync(file)) cpSync(file, path.join(folder, file), { recursive: true });
}

function copyCommit(folder: string, commit: string) {
  execFileSync("tar", ["-x", "-C", folder], { input: execFileSync("git", ["archive", commit], { maxBuffer: 2 ** 30 }) });
}

/** A dev server of its own in a copy of the code, since Next.js refuses a second one in a folder. /screens is on dev servers only. */
async function serve(name: Side["name"], called: string, folder: string, started: ChildProcess[]): Promise<Side> {
  const log = path.join(folder, ".dev-server.log");
  const output = openSync(log, "w");
  const run = (command: string, args: string[]) => {
    const passed = Object.entries(process.env).filter(([key]) => PASSED_ON.test(key));
    const child = spawn(command, args, { cwd: folder, stdio: ["ignore", output, output], env: { ...Object.fromEntries(passed), PORT: "0" } as unknown as NodeJS.ProcessEnv });
    started.push(child);
    return child;
  };
  const fail = (what: string) => new Error(`${name}: ${what}\n${readFileSync(log, "utf8").slice(-2000)}`);

  const install = run("npm", ["ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"]);
  const code = await new Promise((done) => install.on("exit", done).on("error", done));
  if (code !== 0) throw fail("npm ci failed");

  const server = run(process.execPath, ["scripts/dev.mjs"]);
  const address = path.join(folder, ".dev-url");
  while (!existsSync(address) || !readFileSync(address, "utf8").endsWith("\n")) {
    if (server.exitCode !== null) throw fail("the dev server stopped");
    await sleep(200);
  }
  const url = readFileSync(address, "utf8").trim();
  const answer = await fetch(`${url}/screens`); // compiles it
  if (!answer.ok) throw fail(`/screens answered ${answer.status}`);
  // Without Google's fonts Next.js shows its own instead, on one side or on both.
  if (/failed to (download|fetch) .*(font|google)/i.test(readFileSync(log, "utf8"))) throw fail("a font didn't load");
  return { name, called, folder, url, server };
}

/**
 * A browser whose screen really has this scale. Playwright's own deviceScaleFactor rounds places to whole CSS pixels.
 * Without partial raster every tile is drawn whole, so a rounded corner has the same edge after every repaint.
 */
const launch = ({ width, height, scale }: Size) =>
  chromium.launch({ executablePath: process.env.SHOT_BROWSER || undefined, args: [`--force-device-scale-factor=${scale}`, `--window-size=${width},${height}`, "--disable-partial-raster"] });

/** A page as large as the browser's window. */
async function open(browser: Browser, colorScheme: Scheme): Promise<Page> {
  const context = await browser.newContext({ viewport: null, colorScheme, reducedMotion: "reduce" });
  await context.addInitScript(() => {
    let state = 1;
    Math.random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    window.setInterval = (() => 0) as unknown as typeof window.setInterval; // the bar of a waiting machine stays at its start
    // Next.js's own badge lies over the page.
    document.addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "nextjs-portal { display: none }" })));
  });
  context.setDefaultTimeout(60_000);
  return context.newPage();
}

/** Something that didn't settle in time. The message says what, at which size and on which side. */
export class UnsettledError extends Error {}

/** What `work` gives for each side. When it takes too long on one of them, the error names `what` and that side, once the other one is done too. */
export async function onEach<T>(sides: Pick<Side, "called">[], what: string, work: (i: number) => Promise<T>): Promise<T[]> {
  const results = await Promise.allSettled(sides.map((_, i) => work(i)));
  const late = new Set<string>();
  for (const [i, one] of results.entries()) {
    if (one.status === "fulfilled") continue;
    if (!(one.reason instanceof errors.TimeoutError || one.reason instanceof UnsettledError)) throw one.reason;
    late.add(sides[i].called);
  }
  if (late.size) throw new UnsettledError(`${what}, on ${[...late].join(" and ")}`);
  return results.map((one) => (one as PromiseFulfilledResult<T>).value);
}

/** Does the work, and keeps and prints what didn't settle instead of stopping there. */
export async function goOn(unsettled: string[], work: () => Promise<void>) {
  try {
    await work();
  } catch (error) {
    if (!(error instanceof UnsettledError)) throw error;
    unsettled.push(error.message);
    console.log(`DOESN'T SETTLE ${error.message}`);
  }
}

/** Opens a view and waits until its fonts, pictures and files are there. */
async function show(page: Page, side: Side, view: string) {
  const [state, sprite] = view.split("/");
  const look = JSON.stringify({ width: "full", sprite }); // without a group, one person's
  await page.goto(`${side.url}/screens?${new URLSearchParams({ state, look, bare: "" })}`);
  await settled(page);
}

const settled = (page: Page) =>
  page.waitForFunction(() => {
    /** A picture further down a list or along a row loads only once somebody scrolls there. */
    const later = (image: HTMLImageElement) => {
      if (image.loading !== "lazy") return false;
      const { top, left } = image.getBoundingClientRect();
      for (let around = image.parentElement; around; around = around.parentElement) {
        const [{ overflowX, overflowY }, { bottom, right }] = [getComputedStyle(around), around.getBoundingClientRect()];
        if ((overflowY !== "visible" && top >= bottom) || (overflowX !== "visible" && left >= right)) return true;
      }
      return false;
    };
    return (
      document.querySelector("[data-view]:not([hidden])") &&
      document.fonts.status === "loaded" &&
      [...document.images].every((image) => image.complete || later(image)) &&
      !document.querySelector("dialog [aria-busy=true]") && // the list of buddies, or the word that it didn't load, is still to come
      (document.querySelector("[data-held], [data-fold]:not([hidden])") || // its files are never made, nor those of a sprite that didn't load
        !document.querySelector("a[download][aria-disabled=true]:not([data-blocked=true])")) // on a photo there is no vector
    );
  }, null, { timeout: SETTLES });

/** Waits for the pictures that come from a style sheet, such as the meadow. Otherwise two pictures without them are equal too. */
const stylePictures = (page: Page) =>
  page.evaluate(async () => {
    const urls = [...document.querySelectorAll("*")].flatMap((element) =>
      [undefined, "::before", "::after"].flatMap((part) => {
        const { backgroundImage, borderImageSource, maskImage } = getComputedStyle(element, part);
        return [...`${backgroundImage} ${borderImageSource} ${maskImage}`.matchAll(/url\("(.+?)"\)/g)].map(([, url]) => url);
      }),
    );
    await Promise.all([...new Set(urls)].map((src) => Object.assign(new Image(), { src }).decode().catch(() => {})));
  });

/** The whole screen, which scrolls inside the window: a picture of each part, one below the other. The last one repeats some of the part before it. */
async function parts(page: Page): Promise<Buffer> {
  const scroll = (top: number) =>
    page.evaluate(async (top) => {
      const view = document.querySelector("[data-view]")!;
      view.scrollTo({ top, behavior: "instant" });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return { whole: view.scrollHeight, part: view.clientHeight };
    }, top);
  const { whole, part } = await scroll(0);
  const shots: Buffer[] = [];
  for (let top = 0; top < whole; top += part) {
    await scroll(top);
    shots.push(await page.screenshot({ animations: "disabled" }));
  }
  return shots.length > 1 ? sharp(shots, { join: { across: 1 } }).png().toBuffer() : shots[0];
}

/** The picture once two in a row are equal. */
async function shoot(page: Page): Promise<Buffer> {
  let last: Buffer | undefined;
  for (let i = 0; i < 20; i++) {
    await stylePictures(page);
    const next = await parts(page);
    if (last?.equals(next)) return next;
    last = next;
    await sleep(100);
  }
  throw new UnsettledError("no two pictures in a row are equal");
}

/** Both files of the finished sprite on the meadow, for each outline with and without a shadow. */
async function savedFiles(browser: Browser, side: Side): Promise<Map<string, Buffer>> {
  const page = await open(browser, "light");
  const files = new Map<string, Buffer>();
  const links = page.locator("a[download]");
  await show(page, side, "done");
  /** The files from before a change stay for a moment, so this waits for others. */
  const change = async (make: () => Promise<void>) => {
    const before = await links.first().getAttribute("href");
    await make();
    await page.waitForFunction((before) => [...document.querySelectorAll("a[download]")].every((link) => !["#", before].includes(link.getAttribute("href")!)), before);
  };
  await change(() => page.getByRole("button", { name: "Next scene" }).click());
  for (const outline of ["0", "1", "2", "3"])
    for (const shadow of ["false", "true"]) {
      const [width, dark] = [page.getByRole("slider", { name: "Outline" }), page.getByRole("button", { name: "Shadow" })];
      if ((await width.inputValue()) !== outline) await change(() => width.fill(outline));
      if ((await dark.getAttribute("aria-pressed")) !== shadow) await change(() => dark.click());
      const saved = await links.evaluateAll((links) =>
        Promise.all(links.map(async (link) => ({ name: (link as HTMLAnchorElement).download, bytes: [...new Uint8Array(await (await fetch((link as HTMLAnchorElement).href)).arrayBuffer())] }))),
      );
      for (const { name, bytes } of saved) files.set(`outline-${outline}-shadow-${shadow}-${name}`, Buffer.from(bytes));
    }
  await page.context().close();
  return files;
}

/** Read from the controls of /screens itself, so a new state or group sprite is compared from then on. */
async function has(browser: Browser, side: Side): Promise<Has> {
  const page = await open(browser, "light");
  await page.goto(`${side.url}/screens`);
  const options = page.locator("select[aria-label=State] option");
  await options.first().waitFor({ state: "attached" }); // the list comes with the scripts
  const all = await options.evaluateAll((options) => options.map((option) => ({ state: (option as HTMLOptionElement).value, sprite: (option as HTMLOptionElement).dataset.sprite === "true" })));

  // The address says which sprite a key stands for, and leaves out one person's.
  const shapes: string[] = [];
  const tune = page.getByRole("button", { name: "Tune", exact: true });
  if (await tune.count()) await tune.click();
  const keys = page.getByRole("group", { name: "Sprite", exact: true }).getByRole("button");
  const shape = () => (JSON.parse(new URL(page.url()).searchParams.get("look") ?? "{}") as { sprite?: string }).sprite;
  for (const key of await keys.all()) {
    if ((await key.getAttribute("aria-pressed")) === "true") continue; // one person's, as the page opens
    const before = shape();
    await key.click();
    await page.waitForURL(() => shape() !== before);
    shapes.push(shape()!);
  }
  await page.context().close();
  return { states: all.map(({ state }) => state), sprites: all.filter(({ sprite }) => sprite).map(({ state }) => state), shapes };
}

type Shots = { view: string; name: string; shots: Buffer[]; /** The texts on the last side. */ seen: Seen; again: () => Promise<Buffer[]> };

/** What is wrong with the texts of a view, as lines to print. */
export function textFaults(view: string, seen: Seen): string[] {
  const wordless = !WORDLESS.includes(view) && !seen.texts.some(({ body }) => body);
  return [...(wordless ? ["it shows no text beside its headline"] : []), ...overlaps(seen).filter((overlap) => !ON_PURPOSE.includes(overlap)).map((overlap) => `${overlap} lie over each other`)];
}

/** Calls `each` with every view at every size, by day and at night, and its picture from each side. The second one is taken `later` than the first. What doesn't settle goes into `unsettled` instead. */
async function shootAll(sides: Side[], views: string[], unsettled: string[], each: (shots: Shots) => Promise<void>, later = 0) {
  const started = Date.now();
  let count = 0;
  for (const size of SIZES) {
    const jobs = SCHEMES.flatMap((scheme) => views.filter((view) => size.groups || !view.includes("/")).map((view) => ({ scheme, view })));
    if (!jobs.length) continue;
    const browser = await launch(size);
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        const pages = new Map<Scheme, Page[]>();
        for (let job = jobs.shift(); job; job = jobs.shift()) {
          const { scheme, view } = job;
          const both = pages.get(scheme) ?? (await Promise.all(sides.map(() => open(browser, scheme))));
          pages.set(scheme, both);
          const take = () =>
            onEach(sides, `${view} at ${size.width}x${size.height}, ${scheme}`, async (i) => {
              await show(both[i], sides[i], view);
              await sleep(i * later);
              return shoot(both[i]);
            });
          await goOn(unsettled, async () => {
            const shots = await take();
            const seen = await both.at(-1)!.evaluate(lookAt);
            await each({ view, name: `${view.replace("/", "-")}-${sizeName(size)}-${scheme}`, shots, seen, again: take });
            count++;
          });
        }
      }),
    ).finally(() => browser.close());
    console.log(`${count} pictures after ${Math.round((Date.now() - started) / 1000)}s`);
  }
}

/** What differs between the two pictures of a view, or undefined when they are equal. */
async function change({ name, shots, again }: Shots): Promise<string | undefined> {
  const found = await difference(shots[0], shots[1]);
  if (!found) return undefined;
  const what = `${name}: ${found.pixels === Infinity ? "" : `${found.pixels} pixels, `}${found.where}`;
  // The same code can still draw a pixel another way once in a while. Only a picture that the first side never gives is a change.
  const taken = [shots];
  for (let i = 0; found.pixels <= FEW && i < AGAIN; i++) {
    taken.push(
      await again().catch((error) => {
        console.log(`Differed until it was taken again, ${what}`);
        throw error;
      }),
    );
    for (const [old] of taken) for (const [, now] of taken) if (!(await difference(old, now))) return void console.log(`Equal after ${i + 2} tries, ${what}`);
  }
  return what;
}

function keep(name: string, which: string, data: Buffer) {
  const [stem, end] = [name.replace(/\.\w+$/, ""), path.extname(name) || ".png"];
  writeFileSync(path.join(PICTURES, `${stem}-${which}${end}`), data);
}

/** Prints what differs, doesn't hold still or doesn't settle, and returns the names of the views it is in. */
async function compare(before: Side, branch: Side, only: string[], skips: boolean, unsettled: string[]): Promise<{ differing: Set<string>; moving: Set<string>; faulty: Set<string> }> {
  const browser = await launch(SIZES[1]);
  const [old, now] = await Promise.all([before, branch].map((side) => has(browser, side)));
  if (!now.sprites.length || !now.shapes.length) throw new Error("/screens has no state with a group sprite");
  const all = views(now);
  // An older commit doesn't say which of its states show a sprite, so what the branch says counts for it too.
  const sprites = old.states.filter((state) => old.sprites.includes(state) || now.sprites.includes(state));
  const known = views({ ...old, sprites });
  const both = all.filter((view) => known.includes(view));
  if (!both.length) throw new Error("/screens has no state in both");
  const unknown = only.filter((name) => ![...all, FILES].includes(name));
  if (unknown.length) throw new Error(`/screens has no state ${unknown.join(", ")}`);
  const [ours, theirs] = [branch, before].map(({ folder }) => (existsSync(path.join(folder, LIST)) ? readFileSync(path.join(folder, LIST), "utf8") : ""));
  const skipped = skips ? mayDiffer(ours, theirs, [...known, ...all]) : [];
  const asked = (view: string) => !only.length || only.some((name) => covers(name, view));
  const wanted = (view: string) => asked(view) && !skipped.some((name) => covers(name, view));

  if (skipped.length) console.log(`Skipped, because ${LIST} says they may differ: ${skipped.join(", ")}`);
  const left = names(ours).filter((name) => !skipped.includes(name));
  if (skips && left.length) console.log(`Compared all the same, because main's list has the same line from an earlier change: ${left.join(", ")}`);

  const [differing, moving, faulty] = [new Set<string>(), new Set<string>(), new Set<string>()];
  const read = ({ view, name, seen }: Shots) => {
    for (const fault of textFaults(view, seen)) {
      faulty.add(view);
      console.log(`TEXT ${name}: ${fault}`);
    }
  };
  const report = (view: string, what: string) => (differing.add(view), console.log(`DIFFERS ${what}`));
  for (const view of known) if (!all.includes(view) && !skipped.some((name) => covers(name, view))) report(view, `${view}: gone`);

  await shootAll([before, branch], both.filter(wanted), unsettled, async (taken) => {
    read(taken);
    const what = await change(taken);
    if (!what) return;
    report(taken.view, what);
    [before, branch].forEach(({ name }, i) => keep(taken.name, name, taken.shots[i]));
  });

  // Also one that the list names: it says that a look may change, not that it may move.
  const added = all.filter((view) => !known.includes(view) && asked(view));
  if (added.length) {
    console.log(`Not compared but taken twice, because only this folder has them: ${added.join(", ")}`);
    await shootAll([branch, branch], added, unsettled, async (taken) => {
      read(taken);
      const what = await change(taken);
      if (!what) return;
      moving.add(taken.view);
      console.log(`DOESN'T HOLD STILL ${what}`);
      ["first", "second"].forEach((name, i) => keep(taken.name, name, taken.shots[i]));
    }, LATER);
  }

  // A look that may differ is still read.
  const unread = both.filter((view) => asked(view) && !wanted(view));
  if (unread.length) await shootAll([branch], unread, unsettled, async (taken) => read(taken));

  if (wanted(FILES)) await goOn(unsettled, async () => {
    const [old, now] = await onEach([before, branch], `${FILES} at ${SIZES[1].width}x${SIZES[1].height}`, (i) => savedFiles(browser, [before, branch][i]));
    for (const name of new Set([...old.keys(), ...now.keys()])) {
      const [a, b] = [old.get(name), now.get(name)];
      if (a && b?.equals(a)) continue;
      report(FILES, `${FILES}, ${name}`);
      if (a) keep(name, before.name, a);
      if (b) keep(name, branch.name, b);
    }
    console.log(`${now.size} saved files compared`);
  });
  await browser.close();
  return { differing, moving, faulty };
}

/** This folder's picture of every state, with every group sprite too, one file each. */
async function shots(side: Side, folder: string, unsettled: string[]) {
  const browser = await launch(SIZES[1]);
  const all = views(await has(browser, side));
  await browser.close();
  if (!all.some((view) => view.includes("/"))) throw new Error("/screens has no state with a group sprite");
  await shootAll([side], all, unsettled, async ({ name, shots: [shot] }) => writeFileSync(path.join(folder, `${name}.png`), shot));
}

const listUnsettled = (unsettled: string[]) => unsettled.length && console.log(`\nThese states didn't settle, so nothing was compared there:\n${unsettled.map((one) => `  ${one}`).join("\n")}`);

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ options: { shots: { type: "string" }, since: { type: "string" }, always: { type: "boolean" } }, allowPositionals: true });
  const whole = values.shots === undefined && values.since === undefined && !positionals.length;
  const main = git("merge-base", "HEAD", "origin/main").trim();
  if (whole && !values.always && !changedSince(main).length) return console.log("Skipped: the branch changes no file that a run reads, so no picture can differ from main. -- --always runs it anyway."), 0;
  const relied = whole && !values.always && earlierPass(main);
  if (relied) return console.log(`Passed already: this relies on the run at commit ${relied.slice(0, 7)}. Nothing that a run reads has changed since. -- --always runs it anyway.`), 0;
  const root = mkdtempSync(path.join(tmpdir(), "screens-"));
  const started: ChildProcess[] = [];
  const unsettled: string[] = [];
  const clean = async () => {
    const left = started.filter((child) => child.exitCode === null && child.signalCode === null);
    const gone = left.map((child) => new Promise((done) => child.on("exit", done)));
    for (const child of left) child.kill();
    await Promise.race([Promise.all(gone), sleep(10_000)]);
    for (const child of left) child.kill("SIGKILL"); // nobody may write into the folders any more
    await Promise.all(gone);
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  const stop = async (why: string) => {
    listUnsettled(unsettled);
    console.error(`screens: ${why}`);
    await clean();
    process.exit(2);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => stop(signal));
  setTimeout(() => stop(`not done after ${LIMIT / 60_000} minutes`), LIMIT).unref();

  try {
    const folder = (name: Side["name"]) => (mkdirSync(path.join(root, name)), path.join(root, name));
    const at = cleanCommit(); // now, because a commit can be made while this runs
    copyBranch(folder("branch"));
    const ours = cleanCommit() === at ? at : undefined; // an edit during the copy
    if (values.shots !== undefined) {
      if (!existsSync(values.shots)) throw new Error("--shots names no folder");
      await shots(await serve("branch", "the branch", path.join(root, "branch"), started), values.shots, unsettled);
      listUnsettled(unsettled);
      return unsettled.length ? 1 : 0;
    }
    const commit = values.since === undefined ? main : git("rev-parse", "--verify", `${values.since}^{commit}`).trim();
    const than = values.since === undefined ? "main" : commit.slice(0, 7);
    copyCommit(folder("before"), commit);
    rmSync(PICTURES, { recursive: true, force: true });
    mkdirSync(PICTURES);
    console.log(`Compares this folder with ${values.since === undefined ? `main at ${commit.slice(0, 7)}` : than}`);
    const [before, branch] = await Promise.all((["before", "branch"] as const).map((name) => serve(name, name === "before" ? than : "the branch", path.join(root, name), started)));
    const { differing, moving, faulty } = await compare(before, branch, positionals, values.since === undefined, unsettled);
    if (moving.size) console.log(`\nThese states don't hold still: ${[...moving].join(", ")}\nTwo pictures of the same code differ, in ${PICTURES}/. With reduced motion a state on /screens may not start anything by itself.`);
    if (faulty.size) console.log(`\nThese states have a text over something else, or none at all: ${[...faulty].join(", ")}\nIf that is on purpose, add it to ON_PURPOSE or WORDLESS in scripts/screens.ts.`);
    listUnsettled(unsettled);
    if (!differing.size) {
      console.log(`Nothing else differs from ${than}.`);
      if (moving.size || faulty.size || unsettled.length) return 1;
      if (whole && ours) notePass({ commit: ours, base: main });
      return 0;
    }
    console.log(`\nDifferent from ${than}: ${[...differing].join(", ")}\nThe pictures are in ${PICTURES}/.${values.since === undefined ? ` If this is on purpose, name them in ${LIST}.` : ""}`);
    return 1;
  } finally {
    await clean();
  }
}

if (import.meta.main)
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`screens: ${error instanceof Error ? error.message : error}`);
      process.exit(2);
    },
  );
