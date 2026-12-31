import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { errors } from "playwright-core";
import sharp from "sharp";
import { afterEach, expect, test } from "vitest";
import { overlaps, type Seen, type Text } from "./screen-text";
import { cleanCommit, difference, earlierPass, goOn, mayDiffer, notePass, onEach, reads, SIZES, sizeName, textFaults } from "./screens";

const picture = (width: number, spots: [number, number][] = []) => {
  const data = Buffer.alloc(width * 5 * 3, 200);
  for (const [x, y] of spots) data[(y * width + x) * 3] = 201;
  return sharp(data, { raw: { width, height: 5, channels: 3 } }).png().toBuffer();
};

test("pictures with the same pixels don't differ, however they are compressed", async () => {
  const one = await picture(9, [[2, 1]]);
  expect(await difference(one, await sharp(one).png({ compressionLevel: 0 }).toBuffer())).toBeUndefined();
});

test("one pixel that is one shade off is found, and where", async () => {
  expect(await difference(await picture(9), await picture(9, [[2, 1]]))).toEqual({ pixels: 1, where: "within 1 x 1 at 2,1" });
  expect(await difference(await picture(9), await picture(9, [[2, 1], [5, 3]]))).toEqual({ pixels: 2, where: "within 4 x 3 at 2,1" });
});

test("pictures of another size differ", async () => {
  expect(await difference(await picture(9), await picture(10))).toEqual({ pixels: Infinity, where: "9 x 5 before, 10 x 5 here" });
});

test("every size has a name of its own, or its pictures would replace another's", () => {
  expect(new Set(SIZES.map(sizeName)).size).toBe(SIZES.length);
});

const states = ["empty", "done"];

test("a branch names what may differ", () => {
  expect(mayDiffer("# why\ndone # the new key\n\nsaved-files\n", "# why\n", states)).toEqual(["done", "saved-files"]);
});

test("a line left over from a merged pull request allows nothing, even beside a new one or for a state that is gone", () => {
  expect(mayDiffer("done\n", "done\n", states)).toEqual([]);
  expect(mayDiffer("gone\n", "gone\n", states)).toEqual([]);
  expect(mayDiffer("# other words\ndone\nempty\n", "# words\ndone\n", states)).toEqual(["empty"]);
});

test("a state that changes again has a new reason", () => {
  expect(mayDiffer("done # a wider key\n", "done # a new key\n", states)).toEqual(["done"]);
});

test("a misspelled state is an error", () => {
  expect(() => mayDiffer("doen\n", "", states)).toThrow("doen");
});

test("a line can name one group sprite of a state", () => {
  const views = ["done", "done/wide", "done/tall"];
  expect(mayDiffer("done/wide # lower\n", "", views)).toEqual(["done/wide"]);
  expect(() => mayDiffer("done/round\n", "", views)).toThrow("done/round");
});

/** A text of one line, 100 by 20. */
const text = (words: string, left: number, top: number, more: Partial<Text> = {}): Text => ({ words, boxes: [{ left, top, right: left + 100, bottom: top + 20 }], block: top * 1000 + left, button: -1, body: true, ...more });
const seen = (texts: Text[], ...buttons: Seen["buttons"]): Seen => ({ texts, buttons });
const back = { words: "Back", box: { left: 0, top: 0, right: 60, bottom: 30 } };

test("a text over a button or another text is a fault, and its own button isn't", () => {
  expect(overlaps(seen([text("1 coin", 50, 5), text("Back", 0, 5, { button: 0, boxes: [{ left: 5, top: 5, right: 45, bottom: 25 }] })], back))).toEqual(['"1 coin" and the button "Back"']);
  expect(overlaps(seen([text("one", 0, 0), text("two", 90, 10)]))).toEqual(['"one" and "two"']);
});

test("texts side by side, lines close to each other and the parts of one paragraph don't lie over each other", () => {
  expect(overlaps(seen([text("one", 0, 0), text("beside", 100, 0), text("below", 0, 15)]))).toEqual([]);
  expect(overlaps(seen([text("part", 0, 0, { block: 1 }), text("bold", 50, 0, { block: 1 })]))).toEqual([]);
});

test("a state has to show a text beside its headline, unless it is made without one", () => {
  const headline = seen([text("Counts", 0, 0, { body: false })]);
  expect(textFaults("counts", headline)).toEqual(["it shows no text beside its headline"]);
  expect(textFaults("unavailable", headline)).toEqual([]);
  expect(textFaults("counts", seen([text("Make key", 0, 0)]))).toEqual([]);
});

test("a run reads the site, the packages and its own files, not documents, tests and other scripts", () => {
  const own = [...readFileSync("scripts/screens.ts", "utf8").matchAll(/from "\.\/(.+?)"/g)].map(([, name]) => `scripts/${name}`);
  expect(own).toContain("scripts/screen-text.ts");
  for (const file of [...own, "scripts/screens.ts", "scripts/screens-may-differ.txt", "scripts/dev.mjs", "app/globals.css", "lib/look.ts", "public/examples/a.png", "package-lock.json", "next.config.ts"]) expect(reads(file), file).toBe(true);
  for (const file of ["README.md", "app/page.test.ts", "db/credits.sql", "scripts/buy-pack.ts", "scripts/screens.test.ts", ".github/local-checks"]) expect(reads(file), file).toBe(false);
});

let folder: string | undefined;
const root = process.cwd();
afterEach(() => {
  process.chdir(root);
  if (folder) rmSync(folder, { recursive: true });
  folder = undefined;
});

/** An empty repository in a folder that goes after the test. `commit` returns the new commit. */
function repository() {
  const here = (folder = mkdtempSync(join(tmpdir(), "screens-test-")));
  const run = (...args: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "core.hooksPath=/dev/null", ...args], { cwd: here, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const save = (file: string, content: string) => (mkdirSync(dirname(join(here, file)), { recursive: true }), writeFileSync(join(here, file), content));
  const commit = (file: string, content: string) => (save(file, content), run("add", "."), run("commit", "-qm", "chore: x"), run("rev-parse", "HEAD"));
  run("init", "-q");
  return { here, run, save, commit };
}

test("a pass counts until a file that a run reads changes, here or on main, and names its commit", () => {
  const { here, save, commit } = repository();
  const main = commit("app/page.tsx", "1");
  const newerMain = commit("app/page.tsx", "2");
  process.chdir(here);
  expect(earlierPass(newerMain)).toBeUndefined();
  expect(cleanCommit()).toBe(newerMain);
  notePass({ commit: newerMain, base: newerMain });
  commit("README.md", "words");
  expect(earlierPass(newerMain)).toBe(newerMain);
  expect(earlierPass(main)).toBeUndefined();
  save("lib/new.ts", "not committed");
  expect(earlierPass(newerMain)).toBeUndefined();
  expect(cleanCommit()).toBeUndefined();
  rmSync(join(here, "lib/new.ts"));
  expect(earlierPass(newerMain)).toBe(newerMain);
  commit("lib/look.ts", "3");
  expect(earlierPass(newerMain)).toBeUndefined();
});

test("a run is skipped only when the branch changes no file that it reads, and never with --always or a named state", () => {
  const { here, run, save, commit } = repository();
  // Without a package-lock.json here, a run that isn't skipped fails at its first step, npm ci.
  const screens = (...args: string[]) => {
    const { status, stdout } = spawnSync(process.execPath, [join(root, "scripts/screens.ts"), ...args], { cwd: here, encoding: "utf8" });
    return stdout.startsWith("Skipped: ") && stdout.trim().split("\n").length === 1 ? `skipped, ${status}` : stdout.startsWith("Compares ") ? `ran, ${status}` : stdout;
  };
  run("update-ref", "refs/remotes/origin/main", commit("app/page.tsx", "1"));
  commit("scripts/spike/new.py", "2");
  commit("app/page.test.ts", "3");
  expect(screens()).toBe("skipped, 0");
  expect(screens("--always")).toBe("ran, 2");
  expect(screens("done")).toBe("ran, 2");
  save("lib/new.ts", "not committed");
  expect(screens()).toBe("ran, 2");
  rmSync(join(here, "lib/new.ts"));
  commit("app/page.tsx", "4");
  expect(screens()).toBe("ran, 2");
}, 60_000);

test("what doesn't settle is named with its side, and the rest is still compared", async () => {
  const sides = [{ called: "main" }, { called: "the branch" }];
  const [unsettled, compared]: [string[], number[][]] = [[], []];
  const late = () => Promise.reject(new errors.TimeoutError("Timeout 60000ms exceeded"));
  const take = (what: string, ...works: (() => Promise<number>)[]) => goOn(unsettled, async () => void compared.push(await onEach(sides, what, (i) => works[i]())));
  const one = async () => 1;
  await take("box-one at 390x844, dark", one, late);
  await take("box-many at 320x568, light", late, late);
  await take("done at 390x844, light", one, one);
  expect(unsettled).toEqual(["box-one at 390x844, dark, on the branch", "box-many at 320x568, light, on main and the branch"]);
  expect(compared).toEqual([[1, 1]]);
  await expect(take("done", one, () => Promise.reject(new Error("the browser is gone")))).rejects.toThrow("the browser is gone");
});
