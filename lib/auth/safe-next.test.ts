import { expect, test } from "vitest";
import { safeNext } from "./safe-next";

test("a path on this site stays as it is", () => {
  expect(safeNext("/s/abc?size=2&name=a%20b#top")).toBe("/s/abc?size=2&name=a%20b#top");
});

test.each(["//evil.com", "/\\evil.com", "/\t/evil.com", "/.//evil.com", "/a/..//evil.com", "/.\\\\evil.com", "https://evil.com", "javascript:alert(1)", "", undefined, ["/a"]])(
  "%j goes home",
  (next) => {
    expect(safeNext(next)).toBe("/");
  },
);
