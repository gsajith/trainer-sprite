import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { LEFT_OUT } from "./states";

/** The styles without their comments and without what only somebody who asked for less motion gets. */
function moving(file: string) {
  let css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (let from; (from = css.search(/@media[^{]*prefers-reduced-motion: reduce\)/)) >= 0; ) {
    let [end, depth] = [css.indexOf("{", from), 0];
    do depth += css[end] === "{" ? 1 : css[end] === "}" ? -1 : 0;
    while ((end++, depth));
    css = css.slice(0, from) + css.slice(end);
  }
  return css;
}

/** The one fade that the owner asked for: the dark behind the coin packs dialog, named by its selector. */
const ASKED = { file: "app/machine/coin-dialog.module.css", rules: /\.dialog(\[data-leaves\])?::backdrop\s*\{[^{}]*\}/g };

test("nothing on the site fades or blends its color between two states, but for somebody who asked for less motion", () => {
  const files = globSync("app/**/*.css").filter((file) => !LEFT_OUT.some((page) => file.startsWith(`app${page}/`)));
  const fades = files.flatMap((file) => {
    const css = file === ASKED.file ? moving(file).replace(ASKED.rules, "") : moving(file);
    const names = [...css.matchAll(/@keyframes ([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)/g)].filter(([, , steps]) => /[{;\s]opacity:/.test(steps)).map(([, name]) => name).filter((name) => new RegExp(`animation(-name)?:[^;}]*[\\s,]${name}[\\s;,}]`).test(css));
    const turns = [...css.matchAll(/transition(?:-property)?:([^;}]*)/g)].filter(([, what]) => /\b(opacity|all|color|background(-color)?|fill|stroke)\b/.test(what)).map(() => "transition");
    return [...new Set([...names, ...turns])].map((one) => `${file}: ${one}`);
  });
  expect(fades).toEqual([]);
});
