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

/** Still to go with #360's second part. */
const LEFT = ["app/machine/machine.module.css: title-in", "app/sign-in/sign-in.module.css: transition"];

test("nothing on the site fades between two states, but for somebody who asked for less motion", () => {
  const files = globSync("app/**/*.css").filter((file) => !LEFT_OUT.some((page) => file.startsWith(`app${page}/`)));
  const fades = files.flatMap((file) => {
    const css = moving(file);
    const names = [...css.matchAll(/@keyframes ([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)/g)].filter(([, , steps]) => /[{;\s]opacity:/.test(steps)).map(([, name]) => name).filter((name) => new RegExp(`animation(-name)?:[^;}]*[\\s,]${name}[\\s;,}]`).test(css));
    const turns = [...css.matchAll(/transition(?:-property)?:([^;}]*)/g)].filter(([, what]) => /\bopacity\b/.test(what)).map(() => "transition");
    return [...new Set([...names, ...turns])].map((one) => `${file}: ${one}`);
  });
  expect(fades.sort()).toEqual(LEFT);
});
