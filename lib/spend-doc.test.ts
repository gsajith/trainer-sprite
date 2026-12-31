import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { expect, test } from "vitest";
import { FREE_SHARE, MOST_CHECKS, PER_ADDRESS, PER_BROWSER, PER_BROWSER_WITH_CREDIT } from "./checked";
import { FREE_HASH_DAYS, VISITOR_COOKIE_DAYS } from "./sprite-api";

// Holds docs/spend-paths.md to what the code says.
const doc = readFileSync("docs/spend-paths.md", "utf8");

test("the days the spend doc quotes are the code's", () => {
  const cookie = /The cookie itself lasts (\d+) days/;
  expect(Number(doc.match(cookie)?.[1])).toBe(VISITOR_COOKIE_DAYS);
  // Every other number of days in the doc is about how long the hashes are kept.
  const hashes = [...doc.replace(cookie, "").matchAll(/(\d+) days/g)].map(([, days]) => Number(days));
  expect(hashes).not.toEqual([]);
  expect(hashes.filter((days) => days !== FREE_HASH_DAYS)).toEqual([]);
});

test("the limits on checks the spend doc quotes are the code's", () => {
  const quoted = (pattern: RegExp) => doc.match(pattern)?.slice(1).map(Number);
  expect(quoted(/\*\*(\d+) an hour and (\d+) a day per browser\*\*/)).toEqual(PER_BROWSER.map(({ most }) => most));
  expect(quoted(/\*\*(\d+) an hour and (\d+) a day per browser with a credit\*\*/)).toEqual(PER_BROWSER_WITH_CREDIT.map(({ most }) => most));
  expect(quoted(/a browser starts at most (\d+) different photos a day, or (\d+) /)).toEqual([PER_BROWSER, PER_BROWSER_WITH_CREDIT].map(([, day]) => day.most));
  expect(quoted(/\*\*(\d+) an hour and (\d+) a day per address\*\*/)).toEqual(PER_ADDRESS.map(({ most }) => most));
  expect(doc).toContain(`**${MOST_CHECKS.toLocaleString("en-US")} a day for the whole site**`);
  const free = FREE_SHARE * MOST_CHECKS;
  expect(doc).toContain(`can use ${free.toLocaleString("en-US")} of them, and the last ${(MOST_CHECKS - free).toLocaleString("en-US")} are kept`);
  expect(quoted(/Whoever has (\d+) addresses/)).toEqual([free / PER_ADDRESS[1].most]);
});

/** Every string and JSX text in the pages' source. Comments aren't among them. */
function appStrings(): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  for (const name of readdirSync("app", { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(name) || name.includes(".test.")) continue;
    visit(ts.createSourceFile(name, readFileSync(`app/${name}`, "utf8"), ts.ScriptTarget.Latest, true));
  }
  return found;
}

test("every label the spend doc quotes is a string in app/", () => {
  const labels = [...doc.matchAll(/"([^"\n]+)"/g)].map(([, label]) => label);
  expect(labels).not.toEqual([]);
  const strings = appStrings();
  expect(labels.filter((label) => !strings.some((text) => text.includes(label)))).toEqual([]);
});
