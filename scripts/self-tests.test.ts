import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

const main = 'if __name__ == "__main__":\n';
const tested = `${main}    p.add_argument("--self-test")\n`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "self-tests-"));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "spike/style"), { recursive: true });
  // Stands in for uv: names the script it was given, and fails the one called broken.py.
  writeFileSync(join(dir, "bin/uv"), '#!/bin/sh\necho "ran $5 $6"\ncase $5 in *broken.py) exit 1;; esac\n', { mode: 0o755 });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "spike", name), text);
  const env = { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}` };
  return spawnSync("bash", [resolve(import.meta.dirname, "self-tests.sh"), "spike"], { cwd: dir, env, encoding: "utf8" });
}

test("runs every self-test, and leaves modules alone", () => {
  const { status, stdout } = run({ "a.py": tested, "style/b.py": tested, "module.py": "x = 1\n" });
  expect(stdout.match(/ran .*/g)).toEqual(["ran spike/a.py --self-test", "ran spike/style/b.py --self-test"]);
  expect(status).toBe(0);
});

test("fails on a script with a __main__ block and no --self-test", () => {
  const { status, stdout } = run({ "a.py": tested, "new.py": main });
  expect(stdout).toContain("== spike/new.py\nno --self-test");
  expect(status).toBe(1);
});

test("fails when one self-test fails, after running the rest", () => {
  const { status, stdout } = run({ "broken.py": tested, "z.py": tested });
  expect(stdout).toContain("ran spike/z.py");
  expect(status).toBe(1);
});

test("fails on a script whose --out skips the folder guard", () => {
  const guarded = `${tested}    p.add_argument("--out", type=outside_repo)\n`;
  const bare = `${tested}    p.add_argument("--out", type=Path)\n`;
  const wrapped = `${tested}    p.add_argument(\n        '--out',\n    )\n`;
  const defaulted = `${tested}    p.add_argument("--out", type=outside_repo, default=here)\n`;
  const { status, stdout } = run({ "a.py": guarded, "bare.py": bare, "defaulted.py": defaulted, "wrapped.py": wrapped });
  expect(stdout.match(/== .*\n--out .*/g)?.map((found) => found.split("\n")[0])).toEqual([
    "== spike/bare.py",
    "== spike/defaulted.py",
    "== spike/wrapped.py",
  ]);
  expect(status).toBe(1);
});

test("fails when it finds no scripts", () => {
  expect(run({}).status).toBe(1);
});
