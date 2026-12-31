import { existsSync, globSync } from "node:fs";
import { expect, test } from "vitest";
import { APART, doc, LEFT_OUT, MOTIONS, type Name, shows, STATES, WAYS } from "./states";

const NAMES = Object.keys(STATES) as Name[];
/** The addresses in `app`. A page in a slot stands at the same address as the one it lies over: "@policy/(.)privacy" is "/privacy". One that empties its slot is no page. */
const PAGES = [...new Set(globSync("app/**/{page,not-found}.tsx").filter((file) => file !== "app/@policy/[...rest]/page.tsx").map((file) => `/${file.split("/").slice(1, -1).filter((part) => !part.startsWith("@")).map((part) => part.replace(/^\(\.\)/, "")).join("/")}`))].sort();

test("every page for visitors has a state, and every state a page", () => {
  const has = new Set(NAMES.flatMap((name) => shows(name).pages));
  expect([...has, ...LEFT_OUT].sort()).toEqual(PAGES);
});

test("there is a way between any two pages, but for those that are apart", () => {
  const pagesOf = (names: readonly Name[]) => names.flatMap((name) => shows(name).pages);
  const linked = new Set(WAYS.flatMap(({ from, to }) => pagesOf(from).flatMap((a) => pagesOf(to).flatMap((b) => [`${a} ${b}`, `${b} ${a}`]))));
  const visited = PAGES.filter((page) => !LEFT_OUT.includes(page));
  const apart = (a: string, b: string) => !!APART[a] && !APART[a].pages.includes(b);
  const missing = visited.flatMap((a) => visited.filter((b) => a < b && !linked.has(`${a} ${b}`) && !apart(a, b) && !apart(b, a)).map((b) => `${a} ${b}`));
  expect(missing).toEqual([]);
});

test("every state can be left", () => {
  const left = new Set(WAYS.flatMap(({ from, to, back }) => [...from, ...(back ? to : [])]));
  expect(NAMES.filter((name) => !left.has(name))).toEqual([]);
});

test("only the home page and the coins page have the box, and not while a sprite is on the machine", () => {
  for (const name of NAMES) expect([name, !!shows(name).box]).toEqual([name, shows(name).pages.some((page) => page === "/" || page === "/coins") && name !== "making" && name !== "finished"]);
});

test("the motions of a way fit what its two states show", () => {
  const always = (pill?: string) => !!pill && !pill.includes(", when");
  /** Whether there is one hangs on the photo, and a way that changes that names the photo. */
  const withPhoto = (pill?: string) => !!pill?.includes(", when there is a photo");
  const wrong = WAYS.flatMap(({ from, to, motions }) =>
    from.flatMap((a) =>
      to.flatMap((b) => {
        const [one, other] = [shows(a), shows(b)];
        const has = (...any: (keyof typeof MOTIONS)[]) => motions.some((motion) => any.includes(motion));
        const says = [
          !one.box !== !other.box && !has("box", "shut", "push") && "the box comes or goes",
          always(one.pill) !== always(other.pill) && !(withPhoto(one.pill) && other.pill) && !(withPhoto(other.pill) && one.pill) && !has("pill") && "the pill comes or goes",
          !one.title !== !other.title && !has("title") && "a sign becomes a title",
          !!one.sign && !!other.sign && one.sign !== other.sign && !has("turn", "title", "merge") && "the sign says something else",
          !!one.title && !!other.title && one.title !== other.title && !has("title") && "the title says something else",
          !!one.narrow !== !!other.narrow && !has("body") && "the machine gets another width",
        ];
        return says.filter(Boolean).map((what) => `${a} to ${b}: ${what as string}`);
      }),
    ),
  );
  expect(wrong).toEqual([]);
});

test("every motion is in the file that the table names", () => {
  expect(Object.values(MOTIONS).filter(({ file }) => !existsSync(`app/machine/${file}`))).toEqual([]);
});

test("docs/ways.md is what the list makes", async () => {
  await expect(doc()).toMatchFileSnapshot("../../docs/ways.md");
});
