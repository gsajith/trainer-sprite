import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

const main = 'if __name__ == "__main__":\n';
// Real Python, because the --out rule asks the script itself. `outside_repo` stands in for folders.py.
const script = (...lines: string[]) =>
  `import argparse
from pathlib import Path
def outside_repo(text):
    raise argparse.ArgumentTypeError("inside the git repo")
${main}    p = argparse.ArgumentParser()
    p.add_argument("--self-test", action="store_true")
${lines.map((line) => `    ${line}\n`).join("")}    p.parse_args()
`;
const tested = script();

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "self-tests-"));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "spike/style"), { recursive: true });
  // Stands in for uv: names the script it was given, and fails the one called broken.py. With
  // --out it runs the script, as uv would, and it runs source_checks.py
  // for real, after saying which Python was asked for.
  writeFileSync(
    join(dir, "bin/uv"),
    '#!/bin/sh\ncase $6 in *source_checks.py) echo "parsed $7 on $5"; shift 5; exec python3 "$@";; esac\nshift 4\n[ "$2" = --out ] && exec python3 "$@"\necho "ran $1 $2"\ncase $1 in *broken.py) exit 1;; esac\n',
    { mode: 0o755 },
  );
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
  const { status, stdout } = run({
    "guarded.py": script('p.add_argument("--out", type=outside_repo)'),
    "bare.py": script('p.add_argument("--out", type=Path)'),
    "looped.py": script('for name in ("--raw", "--out"):', "    p.add_argument(name, type=Path)"),
    "defaulted.py": script('p.add_argument("--out", help="(a folder)", type=outside_repo, default=Path("x"))'),
  });
  expect([...stdout.matchAll(/== (.*)\nran .*\n--out/g)].map((found) => found[1])).toEqual([
    "spike/bare.py",
    "spike/defaulted.py",
    "spike/looped.py",
  ]);
  expect(status).toBe(1);
});

test("parses each file on the oldest Python its header allows, or the folder's oldest", () => {
  const header = (version: string) => `# /// script\n# requires-python = ">=${version}"\n# ///\n`;
  const { status, stdout } = run({
    "new.py": header("3.12") + tested,
    "old.py": header("3.9") + tested,
    "module.py": "x = 1\n",
  });
  expect(stdout.match(/parsed .*/g)).toEqual([
    "parsed spike/module.py on 3.9",
    "parsed spike/new.py on 3.12",
    "parsed spike/old.py on 3.9",
  ]);
  expect(status).toBe(0);
});

test("fails on a file that does not parse, though no script imports it", () => {
  const { status, stderr } = run({ "a.py": tested, "module.py": "def (:\n" });
  expect(stderr).toContain("spike/module.py:1: does not parse");
  expect(status).toBe(1);
});

test("fails on a module constant assigned twice", () => {
  const { status, stderr } = run({
    "a.py": tested,
    "module.py": "TINT = 45\nA, B = 1, 2\nx = 1\nx = 2\nB: int = 3\nTINT = 0.16\nTABLE = {}\nTABLE[\"a\"] = 1\n",
  });
  expect(stderr).toContain("spike/module.py:6: TINT is assigned twice");
  expect(stderr).toContain("spike/module.py:5: B is assigned twice");
  expect(stderr).not.toContain("x is assigned");
  expect(stderr).not.toContain("TABLE is assigned");
  expect(status).toBe(1);
});

test("fails when it finds no scripts", () => {
  expect(run({}).status).toBe(1);
});
