// `npm run screens`: compares every state of /screens with main, pixel for pixel, and the files that the finished
// sprite's keys save, byte for byte. It takes this folder as it is, committed or not, and the commit of
// origin/main that the branch contains. Exits 0 when they are equal, 1 when one differs, and 2 when it couldn't compare.
//
//   npm run screens                    every state, as .github/local-checks runs it
//   npm run screens -- done sprite     only these states, for a quick look while you work
//   npm run screens -- --since <commit>
//                                      with that commit in place of main, and without skipping anything: what changed
//                                      since then, in a pull request whose list names the states it changes
//   npm run screens -- --shots <dir>   no comparison: this folder's picture of every state, for .github/look-shots
//
// A state that changes on purpose goes in scripts/screens-may-differ.txt. The pictures that differ are
// in .screens/, which git ignores: they stay out of the public repo.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { type Browser, chromium, type Page } from "playwright-core";
import sharp from "sharp";

const LIST = "scripts/screens-may-differ.txt";
const PICTURES = ".screens";
/** Stands for the saved files in the list and on the command line, beside the states. */
export const FILES = "saved-files";
/** Before local-check.sh's 25 minutes are over, because its alarm would leave the servers running. */
const LIMIT = 20 * 60_000;
const AT_ONCE = 6;
/** How many more times a picture that differs in a few pixels is taken on both sides. Any more pixels are a change. */
const AGAIN = 3;
const FEW = 100;
/** All that npm and Next.js need from this shell. The end of their log can land in a public comment, so they get no keys. */
const PASSED_ON = /^(PATH|HOME|USER|LANG|LC_\w+|TMPDIR|SSL_CERT_\w+|NODE_EXTRA_CA_CERTS|npm_config_\w+|(https?|no)_proxy)$/i;
/** Phones show two device pixels or more for one of the page's. */
const SIZES = [
  { width: 320, height: 568, scale: 2 },
  { width: 390, height: 844, scale: 2 },
  { width: 844, height: 390, scale: 2 }, // a phone on its side
  { width: 1280, height: 800, scale: 1 },
];
const SCHEMES = ["light", "dark"] as const;

type Side = { name: "before" | "branch"; folder: string; url: string; server: ChildProcess };
type Size = (typeof SIZES)[number];
type Scheme = (typeof SCHEMES)[number];

const names = (list: string) => list.split("\n").map((line) => line.replace(/#.*/, "").trim()).filter(Boolean);

/**
 * The states this branch may change: the lines of the list that main's list doesn't have. A line that main has too
 * is left over from a merged pull request, so a branch that changes the same state again gives the line a new reason.
 */
export function mayDiffer(ours: string, theirs: string, states: string[]): string[] {
  const old = theirs.split("\n").map((line) => line.trim());
  const allowed = names(ours.split("\n").filter((line) => !old.includes(line.trim())).join("\n"));
  const unknown = allowed.filter((name) => ![...states, FILES].includes(name));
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
async function serve(name: Side["name"], folder: string, started: ChildProcess[]): Promise<Side> {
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
  return { name, folder, url, server };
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

/** Opens a state and waits until its fonts, pictures and files are there. */
async function show(page: Page, side: Side, state: string) {
  const look = JSON.stringify({ width: "full" });
  await page.goto(`${side.url}/screens?${new URLSearchParams({ state, look, bare: "" })}`);
  await settled(page);
}

const settled = (page: Page) =>
  page.waitForFunction(
    () =>
      document.querySelector("[data-view]:not([hidden])") &&
      document.fonts.status === "loaded" &&
      [...document.images].every((image) => image.complete) &&
      !document.querySelector("a[download][aria-disabled=true]"),
  );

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
  throw new Error(`${page.url()} doesn't come to rest`);
}

/** Every file of the finished sprite's save keys, for each outline with and without a shadow. */
async function savedFiles(browser: Browser, side: Side): Promise<Map<string, Buffer>> {
  const page = await open(browser, "light");
  const files = new Map<string, Buffer>();
  const links = page.locator("a[download]");
  await show(page, side, "done");
  for (const outline of ["0", "1", "2", "3"])
    for (const shadow of ["Off", "On"]) {
      for (const [name, option] of [["Outline", outline], ["Shadow", shadow]]) {
        const key = page.getByRole("group", { name }).getByRole("button", { name: option, exact: true });
        if ((await key.getAttribute("aria-pressed")) === "true") continue;
        const before = await links.first().getAttribute("href");
        await key.click();
        // The files of the choice before stay for a moment, so wait for others.
        await page.waitForFunction((before) => !["#", before].includes(document.querySelector("a[download]")!.getAttribute("href")!), before);
      }
      const saved = await links.evaluateAll((links) =>
        Promise.all(links.map(async (link) => ({ name: (link as HTMLAnchorElement).download, bytes: [...new Uint8Array(await (await fetch((link as HTMLAnchorElement).href)).arrayBuffer())] }))),
      );
      for (const { name, bytes } of saved) files.set(`outline-${outline}-shadow-${shadow.toLowerCase()}-${name}`, Buffer.from(bytes));
    }
  await page.context().close();
  return files;
}

/** The states in the list of /screens itself, so a new one is compared from then on. */
async function statesOf(browser: Browser, side: Side): Promise<string[]> {
  const page = await open(browser, "light");
  await page.goto(`${side.url}/screens`);
  const options = page.locator("select[aria-label=State] option");
  await options.first().waitFor({ state: "attached" }); // the list comes with the scripts
  const states = await options.evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  await page.context().close();
  return states;
}

/** Calls `each` with every state at every size, by day and at night, and its picture from each side. */
async function shootAll(sides: Side[], states: string[], each: (state: string, name: string, shots: Buffer[], again: () => Promise<Buffer[]>) => Promise<void>) {
  const started = Date.now();
  let count = 0;
  for (const size of SIZES) {
    const browser = await launch(size);
    const jobs = SCHEMES.flatMap((scheme) => states.map((state) => ({ scheme, state })));
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        const pages = new Map<Scheme, Page[]>();
        for (let job = jobs.shift(); job; job = jobs.shift()) {
          const { scheme, state } = job;
          const both = pages.get(scheme) ?? (await Promise.all(sides.map(() => open(browser, scheme))));
          pages.set(scheme, both);
          const take = () => Promise.all(sides.map(async (side, i) => (await show(both[i], side, state), shoot(both[i]))));
          await each(state, `${state}-${size.width}-${scheme}`, await take(), take);
          count++;
        }
      }),
    ).finally(() => browser.close());
    console.log(`${count} pictures after ${Math.round((Date.now() - started) / 1000)}s`);
  }
}

function keep(name: string, side: Side, data: Buffer) {
  const [stem, end] = [name.replace(/\.\w+$/, ""), path.extname(name) || ".png"];
  writeFileSync(path.join(PICTURES, `${stem}-${side.name}${end}`), data);
}

/** Prints what differs and returns the names of the states it is in. */
async function compare(before: Side, branch: Side, only: string[], skips: boolean): Promise<Set<string>> {
  const browser = await launch(SIZES[1]);
  const [old, now] = await Promise.all([before, branch].map((side) => statesOf(browser, side)));
  const both = now.filter((state) => old.includes(state));
  if (!both.length) throw new Error("/screens has no state in both");
  const unknown = only.filter((name) => ![...now, FILES].includes(name));
  if (unknown.length) throw new Error(`/screens has no state ${unknown.join(", ")}`);
  const [ours, theirs] = [branch, before].map(({ folder }) => (existsSync(path.join(folder, LIST)) ? readFileSync(path.join(folder, LIST), "utf8") : ""));
  const skipped = skips ? mayDiffer(ours, theirs, [...old, ...now]) : [];
  const wanted = (name: string) => !skipped.includes(name) && (!only.length || only.includes(name));

  if (skipped.length) console.log(`Skipped, because ${LIST} says they may differ: ${skipped.join(", ")}`);
  const left = names(ours).filter((name) => !skipped.includes(name));
  if (skips && left.length) console.log(`Compared all the same, because main's list has the same line from an earlier change: ${left.join(", ")}`);
  const added = now.filter((state) => !old.includes(state));
  if (added.length) console.log(`Not compared, because only this folder has them: ${added.join(", ")}`);

  const differing = new Set<string>();
  const report = (state: string, what: string) => (differing.add(state), console.log(`DIFFERS ${what}`));
  for (const state of old) if (!now.includes(state) && !skipped.includes(state)) report(state, `${state}: gone`);

  await shootAll([before, branch], both.filter(wanted), async (state, name, shots, again) => {
    const found = await difference(shots[0], shots[1]);
    if (!found) return;
    const what = `${name}: ${found.pixels === Infinity ? "" : `${found.pixels} pixels, `}${found.where}`;
    // The same code can still draw a pixel another way once in a while. Only a picture that main never gives is a change.
    const taken = [shots];
    for (let i = 0; found.pixels <= FEW && i < AGAIN && !differing.has(state); i++) {
      taken.push(await again());
      for (const [old] of taken) for (const [, now] of taken) if (!(await difference(old, now))) return console.log(`Equal after ${i + 2} tries, ${what}`);
    }
    report(state, what);
    [before, branch].forEach((side, i) => keep(name, side, shots[i]));
  });

  if (wanted(FILES)) {
    const [old, now] = await Promise.all([before, branch].map((side) => savedFiles(browser, side)));
    for (const name of new Set([...old.keys(), ...now.keys()])) {
      const [a, b] = [old.get(name), now.get(name)];
      if (a && b?.equals(a)) continue;
      report(FILES, `${FILES}, ${name}`);
      if (a) keep(name, before, a);
      if (b) keep(name, branch, b);
    }
    console.log(`${now.size} saved files compared`);
  }
  await browser.close();
  return differing;
}

/** This folder's picture of every state, one file each. */
async function shots(side: Side, folder: string) {
  const browser = await launch(SIZES[1]);
  const states = await statesOf(browser, side);
  await browser.close();
  if (!states.length) throw new Error("/screens lists no state");
  await shootAll([side], states, async (_, name, [shot]) => writeFileSync(path.join(folder, `${name}.png`), shot));
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ options: { shots: { type: "string" }, since: { type: "string" } }, allowPositionals: true });
  const root = mkdtempSync(path.join(tmpdir(), "screens-"));
  const started: ChildProcess[] = [];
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
    console.error(`screens: ${why}`);
    await clean();
    process.exit(2);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => stop(signal));
  setTimeout(() => stop(`not done after ${LIMIT / 60_000} minutes`), LIMIT).unref();

  try {
    const folder = (name: Side["name"]) => (mkdirSync(path.join(root, name)), path.join(root, name));
    copyBranch(folder("branch"));
    if (values.shots !== undefined) {
      if (!existsSync(values.shots)) throw new Error("--shots names no folder");
      await shots(await serve("branch", path.join(root, "branch"), started), values.shots);
      return 0;
    }
    const commit = values.since === undefined ? git("merge-base", "HEAD", "origin/main").trim() : git("rev-parse", "--verify", `${values.since}^{commit}`).trim();
    const than = values.since === undefined ? "main" : commit.slice(0, 7);
    copyCommit(folder("before"), commit);
    rmSync(PICTURES, { recursive: true, force: true });
    mkdirSync(PICTURES);
    console.log(`Compares this folder with ${values.since === undefined ? `main at ${commit.slice(0, 7)}` : than}`);
    const [before, branch] = await Promise.all((["before", "branch"] as const).map((name) => serve(name, path.join(root, name), started)));
    const differing = await compare(before, branch, positionals, values.since === undefined);
    if (!differing.size) return console.log(`Nothing else differs from ${than}.`), 0;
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
