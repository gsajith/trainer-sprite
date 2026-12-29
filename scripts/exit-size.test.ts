import { expect, test } from "vitest";
import { problem } from "./exit-size";

test.each([
  ["one that fits", [{ size: 57_823, taken: true }], undefined],
  ["one that is close to what a browser takes", [{ size: 60_001, taken: true }], "over 60000"],
  ["one that was refused and then went in two halves", [{ size: 73_704, taken: false }, { size: 30_000, taken: true }, { size: 20_000, taken: true }], "refused"],
  ["none", [], "no recording"],
  ["one without the page", [{ size: 900, taken: true }], "no recording"],
])("a page that leaves %s", (_, uploads, wrong) => {
  if (wrong) expect(problem(uploads)).toContain(wrong);
  else expect(problem(uploads)).toBeUndefined();
});
