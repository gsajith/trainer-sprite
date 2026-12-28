import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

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
  // Stands in for uv: names the script it was given, and fails the one called broken.py. slow.py takes a second. With
  // --out it runs the script, as uv would, and it runs source_checks.py
  // for real, after saying which Python was asked for. It runs breaks.py and guarded.py for real too,
  // on the computer's own python3, which has to be 3.11 or newer.
  writeFileSync(
    join(dir, "bin/uv"),
    '#!/bin/sh\ncase $6 in *source_checks.py) echo "parsed $7 on $5"; shift 5; exec python3 "$@";; *breaks.py) shift 5; exec python3 "$@";; esac\nshift 4\n[ "$2" = --out ] && exec python3 "$@"\necho "ran $1 $2"\ncase $1 in *slow.py) sleep 1;; *broken.py) exit 1;; *guarded.py) exec python3 "$@";; esac\n',
    { mode: 0o755 },
  );
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(files: Record<string, string>, budget = "960") {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "spike", name), text);
  const env = { ...process.env, SELF_TESTS_BUDGET: budget, PATH: `${join(dir, "bin")}:${process.env.PATH}` };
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

// A script that guards one thing: its self-test fails with "the photo is missing" once photo.py lacks it.
const guarded = tested
  .replace("import argparse\n", "import argparse, photo\n")
  .replace("p.parse_args()", 'p.parse_args()\n    assert photo.sent == ["photo"], "the photo is missing"');
const listed = (over: Record<string, string> = {}) =>
  "[[break]]\n" +
  Object.entries({ name: "no photo", file: "spike/photo.py", old: '"photo"', new: "", says: "the photo is missing", ...over })
    .map(([key, value]) => `${key} = '${value}'\n`)
    .join("");

/** Runs with a list of breaks beside guarded.py, in a repo, which breaks.py copies. */
function runBreaks(breaks: string, photo = 'sent = ["photo"]\n') {
  spawnSync("git", ["init", "-q", dir]);
  // As in this repo. A copied cache would hide a break that leaves the file's size as it was.
  writeFileSync(join(dir, ".gitignore"), "__pycache__/\n");
  const ran = run({ "guarded.py": guarded, "photo.py": photo, "guarded.breaks": breaks });
  expect(readFileSync(join(dir, "spike/photo.py"), "utf8")).toBe(photo);
  return ran;
}

test("passes when the self-test notices every listed break", () => {
  const { status, stdout } = runBreaks(listed() + listed({ name: "another", new: '"sheet"' }));
  expect(stdout).toContain("guarded.breaks: no photo: caught\nguarded.breaks: another: caught");
  expect(status).toBe(0);
});

test("keeps the provider's token from the broken self-test", () => {
  vi.stubEnv("AI_GATEWAY_TOKEN", "photo");
  // With the token this break would put the photo back, and stay green.
  const { stdout } = runBreaks(listed({ new: '__import__("os").environ.get("AI_GATEWAY_TOKEN")' }));
  vi.unstubAllEnvs();
  expect(stdout).toContain("no photo: caught");
});

test.each([
  ["stays green", listed({ new: '"photo", ' }), "no photo: stayed green"],
  ["no longer applies", listed({ old: '"picture"' }), "no photo: no longer applies: its old text is 0 times"],
  ["names a file that is gone", listed({ file: "spike/gone.py" }), "no photo: no longer applies: spike/gone.py isn't a file of this repo"],
  ["names a file by a path out of the copy", listed({ file: "spike/../spike/photo.py" }), "no photo: no longer applies"],
  ["changes nothing", listed({ new: '"photo"' }), "no photo: no longer applies"],
  ["only crashes the script", listed({ new: "photo" }), "no photo: failed without saying 'the photo is missing'"],
])("fails on a break that %s, and names it", (_, breaks, said) => {
  const { status, stdout } = runBreaks(listed({ name: "good" }) + breaks);
  expect(stdout).toContain("guarded.breaks: good: caught");
  expect(stdout).toContain(`guarded.breaks: ${said}`);
  expect(stdout).toContain("FAILED: spike/guarded.breaks");
  expect(status).toBe(1);
});

test("fails on a list of breaks whose self-test fails with nothing broken", () => {
  const { status, stdout } = runBreaks(listed({ old: '"other"' }), 'sent = ["other"]\n');
  expect(stdout).toContain("guarded.breaks shows nothing");
  expect(status).toBe(1);
});

test("fails on an empty list of breaks", () => {
  const { status, stdout } = runBreaks("");
  expect(stdout).toContain("guarded.breaks lists no breaks");
  expect(status).toBe(1);
});

test("prints the seconds of each script, and fails over the budget", () => {
  const files = { "a.py": tested, "slow.py": tested };
  // slow.py is run twice, once for its --out.
  const within = run(files);
  expect(within.stdout).toMatch(/== seconds\n +[1-9]\.\d spike\/slow\.py\n +\d\.\d spike\/a\.py\n +[1-9]\.\d of 960 in all/);
  expect(within.status).toBe(0);
  const over = run(files, "1");
  expect(over.stdout).toContain("FAILED: over the budget of 1 seconds");
  expect(over.status).toBe(1);
});

test("the budget is half of what the hosted job may take, for four at a time", () => {
  const read = (path: string) => readFileSync(resolve(import.meta.dirname, path), "utf8");
  const minutes = Number(read("../.github/workflows/checks.yml").match(/ self-tests:[^]*?timeout-minutes: (\d+)/)![1]);
  expect(read("self-tests.sh")).toContain(`SELF_TESTS_BUDGET:-${(minutes * 60 * 4) / 2}}`);
});

test("runs a list of breaks that .github/local-checks doesn't", () => {
  const { status, stdout } = run({ "large.py": tested, "large.breaks": "" });
  expect(stdout).not.toContain("left to .github/local-checks");
  expect(status).toBe(1);
});

test("leaves a list of breaks to .github/local-checks when that names it", () => {
  // It lists no breaks, so running it would fail.
  const { status, stdout } = run({ "clean_large.py": tested, "clean_large.breaks": "" });
  expect(stdout).toContain("== spike/clean_large.breaks\nleft to .github/local-checks");
  expect(status).toBe(0);
});
