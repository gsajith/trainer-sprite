import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

/** Fractions that are fine, because the sizes for other screens stand beside them. `npm run outline` measures this one. */
const EXCEPTIONS = [
  'app/machine/box.module.css .box .sprite[data-group="true"] calc((100cqi - 10px) / max(var(--columns), var(--rows)))', // smoothed
  "app/machine/machine.module.css .stage 1.5px",
];

/** Each `--art` in a style sheet, the size of one of a sprite's pixels, that a screen may not be able to draw: neither whole pixels, nor rounded (also as a limit in min() or max()), nor for one kind of screen. As "selector value". */
function unsafeArt(css: string): string[] {
  const found: string[] = [];
  const blocks: string[] = []; // the ones around this place, from the outside in
  for (const [, text, end] of css.replace(/\/\*[^]*?\*\//g, "").matchAll(/([^{};]*)([{};])/g)) {
    const value = /^\s*--art\s*:\s*([^]*?)\s*$/.exec(text)?.[1];
    if (value && !/^(\d+px|(?=[^]*\bround\()(round|min|max)\([^]*\))$/.test(value) && !blocks.some((block) => /^@media\b.*\bresolution\b/.test(block))) found.push(`${blocks.findLast((block) => !block.startsWith("@"))} ${value}`);
    if (end === "{") blocks.push(text.trim().replace(/\s+/g, " "));
    if (end === "}") blocks.pop();
  }
  return found;
}

test("a sprite's pixel is a whole number of the screen's", () => {
  const files = readdirSync("app", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".css")).map((file) => `app/${file}`);
  expect(files.flatMap((file) => unsafeArt(readFileSync(file, "utf8")).map((art) => `${file} ${art}`)), "use round(), or set it inside @media (resolution)").toEqual(EXCEPTIONS);
});

test("a fraction is found wherever it stands", () => {
  expect(unsafeArt(".a { --art: 1.25px } @container (min-width: 1px) { .b { color: red; --art: calc(3px / 2); } }")).toEqual([".a 1.25px", ".b calc(3px / 2)"]);
  expect(unsafeArt("/* --art: 1.5px; */ .a { --art: 2px; } .b { --art: round(1.6px, 1px / var(--dots)); } @media (min-resolution: 2dppx) { .c { --art: 1.5px; } }")).toEqual([]);
  expect(unsafeArt(".a { --art: max(var(--dot), min(3px, round(down, 2.5px, var(--dot)))); } .b { --art: max(1.5px, 1px); } .c { --art: calc(round(1.6px, 1px) * 1.3); }")).toEqual([".b max(1.5px, 1px)", ".c calc(round(1.6px, 1px) * 1.3)"]);
  expect(unsafeArt("@media (min-resolution: 2dppx) { .c { --art: 2px; } } .d { --art: 1.5px; }")).toEqual([".d 1.5px"]);
});
