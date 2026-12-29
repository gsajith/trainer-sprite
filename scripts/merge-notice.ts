// Prints what a merge does beyond the code: "this merge changes the production schema" when a file in db/ changes, because every
// production build runs `npm run migrate` (vercel.json), when that itself changes, and each setting that the code reads and main's doesn't, because
// somebody has to set it on the Vercel project. .github/workflows/checks.yml runs it on a pull request's merge commit.
//
//   node scripts/merge-notice.ts <commit of main>
//
// It finds process.env.NAME, process.env["NAME"] and const { NAME } = process.env. A name that is put together from parts, as in
// lib/pack.ts, isn't found.
import { execFileSync } from "node:child_process";
import ts from "typescript";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 2 ** 28 });

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const TEST = /\.test\.\w+$/;

/** The settings that this code reads. A comment or a text that names one doesn't count. */
export function settings(code: string, file = "code.tsx"): string[] {
  const found: string[] = [];
  const isEnv = (node?: ts.Node) => !!node && ts.isPropertyAccessExpression(node) && node.name.text === "env" && ts.isIdentifier(node.expression) && node.expression.text === "process";
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAccessExpression(node) && isEnv(node.expression)) found.push(node.name.text);
    if (ts.isElementAccessExpression(node) && isEnv(node.expression) && ts.isStringLiteralLike(node.argumentExpression)) found.push(node.argumentExpression.text);
    if (ts.isVariableDeclaration(node) && isEnv(node.initializer) && ts.isObjectBindingPattern(node.name))
      for (const { propertyName, name, dotDotDotToken } of node.name.elements) {
        const key = propertyName ?? name;
        if (!dotDotDotToken && (ts.isIdentifier(key) || ts.isStringLiteralLike(key))) found.push(key.text);
      }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true));
  return found.filter((name) => /^\w+$/.test(name)); // a line break in a name would start a line of its own in the notice
}

/** Every setting that the code of a commit reads, tests aside. */
function settingsAt(commit: string): Set<string> {
  const files = git("ls-tree", "-r", "-z", "--name-only", commit).split("\0").filter((file) => CODE.test(file) && !TEST.test(file));
  return new Set(files.flatMap((file) => settings(git("show", `${commit}:${file}`), file)));
}

if (import.meta.main) {
  const main = process.argv[2];
  if (!main) throw new Error("usage: node scripts/merge-notice.ts <commit of main>");
  // On GitHub the line also stands at the top of the pull request's checks. It reads a % as the start of a code.
  const say = (text: string) => console.log(process.env.GITHUB_ACTIONS ? `::notice::${text.replaceAll("%", "%25")}` : text);
  const changed = (...paths: string[]) => git("diff", "--name-only", "--no-renames", main, "HEAD", "--", ...paths).split("\n").filter(Boolean);
  const tables = changed(":(glob)db/*.sql");
  if (tables.length) say(`this merge changes the production schema: ${tables.join(", ")}`);
  const build = changed("scripts/migrate.mjs", "vercel.json"); // they decide what runs on the production tables
  if (build.length) say(`this merge changes the production build: ${build.join(", ")}`);
  const before = settingsAt(main);
  const added = [...settingsAt("HEAD")].filter((name) => !before.has(name)).sort();
  for (const name of added) say(`this merge reads a setting that main does not have: ${name}`);
  if (!tables.length && !build.length && !added.length) console.log("Found no change of db/*.sql, scripts/migrate.mjs or vercel.json, and no new setting.");
}
