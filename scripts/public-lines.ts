// What of a failed run's output may stand in a public comment. local-check.sh posts the last lines that a failed check printed,
// and a filter that looks for secrets can miss one. So nothing here is copied from the output, except numbers of up to three digits and an
// error's kind and code: a line that is one of our own messages is printed as it stands in the source, with "…" for each value.
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";

const KINDS = /\b(AggregateError|APIError|BetterAuthError|NeonDbError|RangeError|ReferenceError|SafeError|Stripe[A-Z][A-Za-z]{2,24}Error|SyntaxError|TimeoutError|TypeError|Error)\b/g;
// Postgres's and Node's own codes only.
const CODE = /\bcode: '([0-5][0-9A-Z]{4}|E[A-Z]{3,14})'/;

type Message = { matches: RegExp; parts: string[] };

/** Every message that a file logs or throws, as the texts around its values. */
function messages(file: string): Message[] {
  const found: string[][] = [];
  const texts = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node)) found.push([node.text]);
    else if (ts.isTemplateExpression(node)) found.push([node.head.text, ...node.templateSpans.map((span) => span.literal.text)]);
    ts.forEachChild(node, texts);
  };
  const visit = (node: ts.Node) => {
    const logs = ts.isCallExpression(node) && node.expression.getText().startsWith("console.");
    const makes = ts.isNewExpression(node) && /Error$/.test(node.expression.getText());
    if (logs || makes) node.arguments?.forEach(texts);
    else ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true));
  return found
    .filter((parts) => parts.join("").replace(/[^a-z]/gi, "").length >= 8) // less would match anything
    .map((parts) => ({ parts, matches: new RegExp(parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.*)")) }));
}

/** Our own messages: the site's, the dev server's and those of buy-pack. The one with the most text first. */
export function ownMessages(): Message[] {
  const site = ["app", "lib"].flatMap((folder) => readdirSync(folder, { recursive: true, encoding: "utf8" }).map((name) => `${folder}/${name}`));
  const files = [...site.filter((file) => /\.tsx?$/.test(file) && !file.includes(".test.")), "scripts/dev.mjs", "scripts/buy-pack.ts", "scripts/preflight.ts"];
  return files.flatMap(messages).sort((a, b) => b.parts.join("").length - a.parts.join("").length);
}

/** The output as lines for a public comment, each once. A line that names no error and isn't ours is left out. */
export function publicLines(output: string, own: Message[]): string[] {
  const lines = output.split("\n").flatMap((full) => {
    const line = full.slice(0, 500);
    const from = /^(server|buy-pack): /.exec(line)?.[0] ?? "";
    for (const { matches, parts } of own) {
      const values = matches.exec(line)?.slice(1);
      if (values) return `${from}${parts.map((part, n) => part + (n < values.length ? (/^\d{1,3}$/.test(values[n]) ? values[n] : "…") : "")).join("")}`.replace(/^((server|buy-pack): )\1/, "$1");
    }
    const kinds = line.match(KINDS) ?? [];
    const kind = kinds.find((name) => name !== "Error") ?? kinds[0];
    const code = CODE.exec(line)?.[1];
    return kind || code ? `${from}${[kind, code].filter(Boolean).join(" ")}` : from === "buy-pack: " ? `${from}failed` : [];
  });
  return [...new Set(lines)];
}
