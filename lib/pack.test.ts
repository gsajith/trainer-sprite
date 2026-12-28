import { expect, test } from "vitest";
import { packOf, PACKS, saved } from "./pack";

test("the larger packs save what the same coins cost in the smallest one", () => {
  expect(PACKS.map((pack) => [pack.credits, pack.dollars, saved(pack)])).toEqual([[10, 3, 0], [30, 7, 2], [100, 20, 10]]);
});

test("only a pack that is for sale can be asked for", () => {
  expect(packOf(30)).toEqual({ credits: 30, dollars: 7 });
  for (const made of [0, 1000, -10, NaN, "30", null, undefined, {}]) expect(packOf(made)).toBeUndefined();
});
