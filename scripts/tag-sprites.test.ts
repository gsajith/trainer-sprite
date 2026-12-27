import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

const script = resolve(import.meta.dirname, "tag-sprites.ts");
const KEY = "made-up-key";
const DATABASE = "postgresql://someone:made-up-password@db.example.com/sprites";

// Loaded before the script, in place of the network: a database of two sprites, and Jev.
const fakeFetch = `
const quoted = "Bearer " + process.env.TYPESAFE_API_KEY;
const likely = { probabilities: { yes: 0.996, no: 0.004 } };
globalThis.fetch = async (url, init) => {
  if (!String(url).startsWith("https://api.typesafe.ai/")) {
    const field = (name) => ({ name, dataTypeID: 25 });
    return Response.json({ command: "SELECT", rowCount: 2, fields: [field("id"), field("png")], rows: [["2.10", "cG5n"], ["2.9", "cG5n"]] });
  }
  new Headers(init.headers); // throws, quoting the value, as the real fetch does
  if (process.env.JEV === "network") throw new TypeError("fetch failed: " + quoted, { cause: new Error(quoted) });
  if (process.env.JEV === "refusal") return new Response(quoted, { status: 401 });
  if (process.env.JEV === "not json") return new Response(quoted);
  const { questions } = JSON.parse(init.body);
  const answers = Object.fromEntries(Object.keys(questions).map((name) => [name, likely]));
  return Response.json({ answers, usage: { input_tokens: process.env.JEV === "text count" ? quoted : 7 } });
};
`;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tag-sprites-"));
  mkdirSync(join(dir, "lib"));
  writeFileSync(join(dir, "fake-fetch.mjs"), fakeFetch);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(env: Record<string, string>) {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--import", "./fake-fetch.mjs", script], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, TYPESAFE_API_KEY: KEY, DATABASE_URL: DATABASE, ...env },
  });
  return { status, stdout, stderr };
}

test.each([
  ["a line break in the key", { TYPESAFE_API_KEY: `${KEY}\nmore` }, /^tagging failed: sprite 2\.\d+: TypeError$/m],
  ["a network error", { JEV: "network" }, /^tagging failed: sprite 2\.\d+: TypeError$/m],
  ["a refusal", { JEV: "refusal" }, /^tagging failed: sprite 2\.\d+: Jev answered 401$/m],
  ["a reply that isn't JSON", { JEV: "not json" }, /^tagging failed: sprite 2\.\d+: SyntaxError$/m],
  ["a mistyped database address", { DATABASE_URL: "someone:made-up-password" }, /^tagging failed: \w+$/m],
])("%s ends the run without quoting a setting", (_, env, line) => {
  const { status, stdout, stderr } = run(env);
  expect(status).toBe(1);
  expect(stderr).toMatch(line);
  for (const secret of [KEY, "made-up-password", "Bearer"]) expect(stdout + stderr).not.toContain(secret);
  expect(existsSync(join(dir, "lib/sprite-poses.json"))).toBe(false);
});

test("a successful run writes the poses in sheet order", () => {
  expect(run({})).toMatchObject({ status: 0, stdout: "Tagged 2 sprites for 14 input tokens.\n" });
  const pose = '{"stance":{"yes":1},"leftArm":{"yes":1},"rightArm":{"yes":1},"facing":{"yes":1}}';
  expect(readFileSync(join(dir, "lib/sprite-poses.json"), "utf8")).toBe(`{\n"2.9": ${pose},\n"2.10": ${pose}\n}\n`);
});

test("a token count that isn't a number isn't printed", () => {
  expect(run({ JEV: "text count" }).stdout).toBe("Tagged 2 sprites for NaN input tokens.\n");
});
