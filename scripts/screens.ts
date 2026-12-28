// `npm run screens`: compares every state of /screens with main, pixel for pixel, and the files that the finished
// sprite's keys save, byte for byte. It takes this folder as it is, committed or not, and the commit of
// origin/main that the branch contains. Exits 0 when they are equal, 1 when one differs, and 2 when it couldn't compare.
//
//   npm run screens                    every state, as .github/local-checks runs it
//   npm run screens -- done sprite     only these states, for a quick look while you work
//
// A state that changes on purpose goes in scripts/screens-may-differ.txt. The pictures that differ are
// in .screens/, which git ignores: they stay out of the public repo.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { type Browser, chromium, type Page } from "playwright-core";
import sharp from "sharp";

const LIST = "scripts/screens-may-differ.txt";
const PICTURES = ".screens";
/** Stands for the saved files in the list and on the command line, beside the states. */
export const FILES = "saved-files";
/** Before local-check.sh's 25 minutes are over, because its alarm would leave the servers running. */
const LIMIT = 20 * 60_000;
const AT_ONCE = 6;
/** Phones show two device pixels or more for one of the page's. */
const SIZES = [
  { width: 320, height: 568, scale: 2 },
  { width: 390, height: 844, scale: 2 },
  { width: 1280, height: 800, scale: 1 },
];
const SCHEMES = ["light", "dark"] as const;

type Side = { name: "main" | "branch"; folder: string; url: string; server: ChildProcess };
type Look = (typeof SIZES)[number] & { scheme: (typeof SCHEMES)[number] };

const names = (list: string) => list.split("\n").map((line) => line.replace(/#.*/, "").trim()).filter(Boolean);

/** The states this branch may change. A list equal to main's is left over from a merged pull request, and allows nothing. */
export function mayDiffer(ours: string, theirs: string, states: string[]): string[] {
  const unknown = names(ours).filter((name) => ![...states, FILES].includes(name));
  if (ours === theirs) return [];
  if (unknown.length) throw new Error(`${LIST} names states that don't exist: ${unknown.join(", ")}`);
  return names(ours);
}

/** How two pictures differ, in words, or undefined when every pixel is the same. */
export async function difference(a: Buffer, b: Buffer): Promise<string | undefined> {
  if (a.equals(b)) return undefined;
  const [one, other] = await Promise.all([a, b].map((png) => sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  const { width, height } = one.info;
  if (width !== other.info.width || height !== other.info.height) return `${width} x ${height} on main, ${other.info.width} x ${other.info.height} here`;
  let [count, left, top, right, bottom] = [0, width, height, 0, 0];
  for (let i = 0; i < width * height; i++) {
    if (one.data.readUInt32LE(i * 4) === other.data.readUInt32LE(i * 4)) continue;
    const [x, y] = [i % width, Math.floor(i / width)];
    count++;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  return count ? `${count} pixels, within ${right - left + 1} x ${bottom - top + 1} at ${left},${top}` : undefined;
}

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 2 ** 28, stdio: ["ignore", "pipe", "pipe"] });

/** What git holds in this folder, with the changes and new files that aren't committed yet. What git ignores, such as .env.local, stays here. */
function copyBranch(folder: string) {
  for (const file of new Set(git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0")))
    if (file && existsSync(file)) cpSync(file, path.join(folder, file), { recursive: true });
}

function copyMain(folder: string, commit: string) {
  execFileSync("tar", ["-x", "-C", folder], { input: execFileSync("git", ["archive", commit], { maxBuffer: 2 ** 30 }) });
}

/** A dev server of its own in a copy of the code, since Next.js refuses a second one in a folder. /screens is on dev servers only. */
async function serve(name: Side["name"], folder: string, started: ChildProcess[]): Promise<Side> {
  const log = path.join(folder, ".dev-server.log");
  const output = openSync(log, "w");
  const run = (command: string, args: string[]) => {
    // Both sides show the public example photos, whatever this shell names.
    const child = spawn(command, args, { cwd: folder, stdio: ["ignore", output, output], env: { ...process.env, PAIRS_FOLDER: "", PHONE_HOST: "", PORT: "0" } });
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

async function open(browser: Browser, { width, height, scale, scheme }: Look): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, colorScheme: scheme, reducedMotion: "reduce" });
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

/** The picture once two in a row are equal. */
async function shoot(page: Page): Promise<Buffer> {
  let last = await page.screenshot({ animations: "disabled" });
  for (let i = 0; i < 20; i++) {
    await sleep(100);
    const next = await page.screenshot({ animations: "disabled" });
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error(`${page.url()} doesn't come to rest`);
}

/** Every file of the finished sprite's save keys, for each outline with and without a shadow. */
async function savedFiles(browser: Browser, side: Side): Promise<Map<string, Buffer>> {
  const page = await open(browser, { ...SIZES[1], scheme: "light" });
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
  const page = await open(browser, { ...SIZES[1], scheme: "light" });
  await page.goto(`${side.url}/screens`);
  const options = page.locator("select[aria-label=State] option");
  await options.first().waitFor({ state: "attached" }); // the list comes with the scripts
  const states = await options.evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
  await page.context().close();
  return states;
}

function keep(name: string, side: Side, data: Buffer) {
  const [stem, end] = [name.replace(/\.\w+$/, ""), path.extname(name) || ".png"];
  writeFileSync(path.join(PICTURES, `${stem}-${side.name}${end}`), data);
}

/** Prints what differs and returns the names of the states it is in. */
async function compare(browser: Browser, main: Side, branch: Side, only: string[]): Promise<Set<string>> {
  const [old, now] = await Promise.all([main, branch].map((side) => statesOf(browser, side)));
  const both = now.filter((state) => old.includes(state));
  if (!both.length) throw new Error("/screens lists no state that main has too");
  const unknown = only.filter((name) => ![...now, FILES].includes(name));
  if (unknown.length) throw new Error(`/screens has no state ${unknown.join(", ")}`);
  const [ours, theirs] = [branch, main].map(({ folder }) => (existsSync(path.join(folder, LIST)) ? readFileSync(path.join(folder, LIST), "utf8") : ""));
  const skipped = mayDiffer(ours, theirs, [...old, ...now]);
  const wanted = (name: string) => !skipped.includes(name) && (!only.length || only.includes(name));

  if (skipped.length) console.log(`Skipped, because ${LIST} says they may differ: ${skipped.join(", ")}`);
  else if (names(ours).length) console.log(`Skipped none: ${LIST} is the same as on main, so it is left over from an earlier change.`);
  const added = now.filter((state) => !old.includes(state));
  if (added.length) console.log(`Not compared, because main doesn't have them: ${added.join(", ")}`);

  const differing = new Set<string>();
  const report = (state: string, what: string) => (differing.add(state), console.log(`DIFFERS ${what}`));
  for (const state of old) if (!now.includes(state) && !skipped.includes(state)) report(state, `${state}: gone`);

  const looks: Look[] = SIZES.flatMap((size) => SCHEMES.map((scheme) => ({ ...size, scheme })));
  const jobs = looks.flatMap((look) => both.filter(wanted).map((state) => ({ look, state })));
  let compared = 0;
  const started = Date.now();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      let pages: { look: Look; of: Page[] } | undefined;
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const { look, state } = job;
        if (pages?.look !== look) {
          await Promise.all((pages?.of ?? []).map((page) => page.context().close()));
          pages = { look, of: await Promise.all([main, branch].map(() => open(browser, look))) };
        }
        const shots = await Promise.all([main, branch].map(async (side, i) => (await show(pages!.of[i], side, state), shoot(pages!.of[i]))));
        const found = await difference(shots[0], shots[1]);
        const name = `${state}-${look.width}-${look.scheme}`;
        if (found) {
          report(state, `${name}: ${found}`);
          [main, branch].forEach((side, i) => keep(name, side, shots[i]));
        }
        if (++compared % 50 === 0) console.log(`${compared} pictures compared in ${Math.round((Date.now() - started) / 1000)}s`);
      }
    }),
  );

  if (wanted(FILES)) {
    const [before, after] = await Promise.all([main, branch].map((side) => savedFiles(browser, side)));
    for (const name of new Set([...before.keys(), ...after.keys()])) {
      const [a, b] = [before.get(name), after.get(name)];
      if (a && b?.equals(a)) continue;
      report(FILES, `${FILES}, ${name}`);
      if (a) keep(name, main, a);
      if (b) keep(name, branch, b);
    }
    console.log(`${after.size} saved files compared`);
  }
  console.log(`${compared} pictures compared`);
  return differing;
}

async function main(): Promise<number> {
  const commit = git("merge-base", "HEAD", "origin/main").trim();
  const root = mkdtempSync(path.join(tmpdir(), "screens-"));
  const started: ChildProcess[] = [];
  let browser: Browser | undefined;
  const clean = async () => {
    const left = started.filter((child) => child.exitCode === null && child.signalCode === null);
    const gone = left.map((child) => new Promise((done) => child.on("exit", done)));
    for (const child of left) child.kill();
    await Promise.race([Promise.all(gone), sleep(10_000)]);
    for (const child of left) child.kill("SIGKILL"); // no-one may write into the folders any more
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
    browser = await chromium.launch();
    const folders = (["main", "branch"] as const).map((name) => path.join(root, name));
    folders.forEach((folder) => mkdirSync(folder));
    copyMain(folders[0], commit);
    copyBranch(folders[1]);
    rmSync(PICTURES, { recursive: true, force: true });
    mkdirSync(PICTURES);
    console.log(`Compares this folder with main at ${commit.slice(0, 7)}`);
    const [main, branch] = await Promise.all([serve("main", folders[0], started), serve("branch", folders[1], started)]);
    const differing = await compare(browser, main, branch, process.argv.slice(2));
    if (!differing.size) return console.log("Nothing else differs from main."), 0;
    console.log(`\nDifferent from main: ${[...differing].join(", ")}\nThe pictures are in ${PICTURES}/. If this is on purpose, name them in ${LIST}.`);
    return 1;
  } finally {
    await browser?.close();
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
