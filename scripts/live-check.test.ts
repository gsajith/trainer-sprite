import { beforeEach, expect, test, vi } from "vitest";
import { problems } from "./live-check";

const NEW = "a".repeat(40);
const OLD = "b".repeat(40);
let site: Record<string, Response>;
beforeEach(() => {
  site = {
    "/": new Response('<script src="/_next/static/chunks/one.js"></script><script src="/_next/static/chunks/two.js"></script>'),
    "/_next/static/chunks/one.js": new Response("let a=1"),
    "/_next/static/chunks/two.js": new Response('let b="phc_made_up"'),
    "/relay/array/phc_made_up/config": Response.json({}),
  };
  vi.stubGlobal("fetch", async (url: URL) => site[url.pathname] ?? new Response(null, { status: 404 }));
});

test("the newest commit with the recorder and its settings is fine", async () => {
  expect(await problems(NEW, NEW)).toEqual([]);
});

test.each<[string, string, () => void, string]>([
  ["an older commit", OLD, () => {}, "newest commit on main is aaaaaaaaa"],
  ["a home page that fails", NEW, () => (site["/"] = new Response(null, { status: 500 })), "home page answers 500"],
  ["no key in any script", NEW, () => (site["/_next/static/chunks/two.js"] = new Response("let b")), "none of the home page's 2 scripts"],
  ["a relay that doesn't answer", NEW, () => (site["/relay/array/phc_made_up/config"] = new Response(null, { status: 502 })), "relay answers 502"],
])("%s is a problem", async (_, deployed, change, line) => {
  change();
  expect(await problems(deployed, NEW)).toEqual([expect.stringContaining(line)]);
});
