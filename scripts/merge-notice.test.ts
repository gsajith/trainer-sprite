import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { settings } from "./merge-notice.ts";

let folder: string;
const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { cwd: folder, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
/** Commits these files, where null takes one away. */
function commit(files: Record<string, string | null>): string {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    if (content === null) rmSync(join(folder, file));
    else writeFileSync(join(folder, file), content);
  }
  git("add", "-A");
  git("commit", "-qm", "chore: a sample");
  return git("rev-parse", "HEAD");
}
/** What the CI step prints for the merge of what is committed now into this commit of main. */
const notice = (main: string, env: Record<string, string> = {}) =>
  execFileSync(process.execPath, [resolve(import.meta.dirname, "merge-notice.ts"), main], { cwd: folder, encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "", ...env } }).trim().split("\n");

let main: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "merge-notice-"));
  git("init", "-q");
  main = commit({ "db/credits.sql": "create table packs ();\n", "lib/old.ts": "export const key = process.env.OLD_KEY;\n", "README.md": "words\n" });
});
afterEach(() => rmSync(folder, { recursive: true }));

test("a change of a table and a new setting are both told, by name", () => {
  commit({ "db/credits.sql": "create table packs (id text);\n", "lib/new.ts": 'export const owner = process.env.OWNER_EMAIL ?? process.env["OTHER"];\nconst { FIRST, SECOND: two } = process.env;\n' });
  expect(notice(main)).toEqual([
    "this merge changes the production schema: db/credits.sql",
    ...["FIRST", "OTHER", "OWNER_EMAIL", "SECOND"].map((name) => `this merge reads a setting that main does not have: ${name}`),
  ]);
  expect(notice(main, { GITHUB_ACTIONS: "true" })[0]).toBe("::notice::this merge changes the production schema: db/credits.sql");
});

test("a new table's file and one that goes count as well", () => {
  commit({ "db/mail.sql": "create table mail ();\n", "db/credits.sql": null });
  expect(notice(main)).toEqual(["this merge changes the production schema: db/credits.sql, db/mail.sql"]);
});

test("a change of the script that applies the tables, or of the build, is told too", () => {
  commit({ "scripts/migrate.mjs": "run();\n", "vercel.json": "{}\n" });
  expect(notice(main)).toEqual(["this merge changes the production build: scripts/migrate.mjs, vercel.json"]);
});

test("a setting that moves, a test's own and a table elsewhere say nothing", () => {
  commit({ "lib/old.ts": null, "lib/moved.ts": "export const key = process.env.OLD_KEY;\n", "lib/new.test.ts": "process.env.ONLY_HERE = '1';\n", "docs/notes.sql": "select 1;\n" });
  expect(notice(main)).toEqual(["Found no change of db/*.sql, scripts/migrate.mjs or vercel.json, and no new setting."]);
});

test("a setting is found however it is read", () => {
  expect(settings("// process.env.NAMED in a comment\n const text = 'process.env.TEXT';")).toEqual([]);
  expect(settings("process.env.A; process.env['B']; const { C, D = '1', E: e } = process.env; process.env[name]; ({ ...process.env });")).toEqual(["A", "B", "C", "D", "E"]);
  expect(settings('const { "F": f, [name]: g } = process.env;')).toEqual(["F"]);
});

test("a name can't put a line of its own into the notice", () => {
  expect(settings('process.env["A\\n::error::made up"]; const { "B\\n::error::made up": b } = process.env;')).toEqual([]);
});
