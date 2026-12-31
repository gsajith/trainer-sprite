// @vitest-environment happy-dom
// @vitest-environment-options {"url": "https://site.test/"}
import { afterEach, expect, test, vi } from "vitest";
import { OWN_PAGE, readSource, sourceOf } from "./visit";

const RUN = "3f0c9d1e-5b7a-4c1e-9a53-0d6f1f1f2a11";
const SHARED = { utm_source: "share", utm_medium: "product", utm_content: "link" };

afterEach(() => {
  vi.restoreAllMocks();
  document.head.innerHTML = "";
  history.replaceState(null, "", "/");
});

/** The source of a page that was opened at `address` from `from`. */
function opened(address: string, from = "", type = "navigate") {
  history.replaceState(null, "", address);
  vi.spyOn(document, "referrer", "get").mockReturnValue(from);
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type }] as never);
  return readSource();
}

test("a visit has the labels of its link, the other site's name and the page it began on", () => {
  expect(opened("/pricing?utm_source=forum&utm_campaign=launch-1&x=1", "https://forum.test/thread/7?by=ada")).toEqual({ utm_source: "forum", utm_campaign: "launch-1", referring_site: "forum.test", landing_path: "/pricing" });
  expect(opened("/")).toEqual({ landing_path: "/" });
  expect(opened("/coins", "https://site.test/")).toEqual({ landing_path: "/coins" });
  expect(opened("/ada@example.com")).toEqual({ landing_path: "other" });
});

test.each(["Forum", "ada@example.com", "a b", "a_b", "", "x".repeat(41), RUN, RUN.replaceAll("-", "")])("the label %s is left out", (label) => {
  expect(opened(`/?utm_source=${encodeURIComponent(label)}`)).toEqual({ landing_path: "/" });
});

test.each(["http://203.0.113.7/", "http://[2001:db8::1]/", "http://printer/", "http://nas.local/", "https://wiki.corp.internal/", "http://router.home.arpa/", "https://box.tail1234.ts.net/"])("the site %s isn't named", (from) => {
  expect(opened("/", from)).toEqual({ landing_path: "/" });
});

test("a visit that a sprite page's address brought is a share, unless its link says otherwise", () => {
  expect(opened(`/sprite/${RUN}`, "https://chat.test/")).toEqual({ ...SHARED, referring_site: "chat.test", landing_path: "/sprite/***" });
  expect(opened(`/sprite/${RUN}?utm_source=forum`)).toEqual({ utm_source: "forum", landing_path: "/sprite/***" });
});

test("neither its maker, a reload nor a way inside the site is a share", () => {
  const plain = { landing_path: "/sprite/***" };
  expect(opened(`/sprite/${RUN}`, "", "reload")).toEqual(plain);
  expect(opened(`/sprite/${RUN}`, "https://site.test/")).toEqual(plain);
  document.head.innerHTML = `<meta name="${OWN_PAGE}">`;
  expect(opened(`/sprite/${RUN}`)).toEqual(plain);
});

test("the server takes only what a page can have said", () => {
  expect(sourceOf({ utm_source: "forum", utm_medium: 7, referring_site: "a site/with a path", landing_path: `/sprite/${RUN}`, other: "x" })).toEqual({ utm_source: "forum" });
  for (const nothing of [null, undefined, "forum", 7]) expect(sourceOf(nothing)).toEqual({});
});

test("the longest source fits in what the payment service takes", () => {
  const longest = sourceOf({ ...Object.fromEntries(["source", "medium", "campaign", "content", "term"].map((name) => [`utm_${name}`, "x".repeat(40)])), referring_site: `${"x".repeat(55)}.test`, landing_path: "/account" });
  expect(Object.keys(longest)).toHaveLength(7);
  expect(JSON.stringify(longest).length).toBeLessThan(500);
});
