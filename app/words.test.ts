import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { expect, test } from "vitest";

// Code says "credit", people read "coin". This reads every string and JSX text in the source for one that slipped through.
const SQL = /\b(select|insert into)\b/;

/** The strings in a file that hold words for a person: a sentence, or a capitalised label. Server logs aren't. */
function words(file: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText().startsWith("console.")) return;
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true));
  return found.filter((text) => !SQL.test(text));
}

const files = ["app", "lib"].flatMap((folder) =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."))
    .map((name) => `${folder}/${name}`),
);

test("no text a person sees says credit", () => {
  const slipped = files.flatMap((file) =>
    words(file)
      .filter((text) => /\bcredits?\b/i.test(text) && (/\s/.test(text) || /^Credits?$/.test(text)))
      .map((text) => `${file}: ${text}`),
  );
  expect(slipped).toEqual([]);
});

// A text that isn't approved yet goes into the code with this marker, in the text or in a comment beside it, so that its page can be built first.
test("no text still waits for approval", () => {
  expect(files.filter((file) => readFileSync(file, "utf8").includes("TEXT_PENDING"))).toEqual([]);
});
