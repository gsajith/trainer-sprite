import { expect, test } from "vitest";
import { fitName } from "./name";

/** Every letter is as wide as the text is high. */
const fit = (name: string, room: number) => fitName(name, room, (text) => text.length);

test("a name stands in one line or two, whichever lets its letters be larger", () => {
  expect(fit("sprite", 84)).toEqual({ size: 14, lines: ["sprite"] });
  expect(fit("mossy pebble", 84)).toEqual({ size: 11, lines: ["mossy", "pebble"] });
  expect(fit("a tiny button", 60)).toEqual({ size: 10, lines: ["a tiny", "button"] });
});

test("a name too long at the smallest size is cut in its middle", () => {
  expect(fit("unpronounceable", 80)).toEqual({ size: 8, lines: ["unpronoun…"] });
  expect(fit("extraordinary marmaladejar", 80)).toEqual({ size: 8, lines: ["extraordi…", "…rmaladejar".slice(-10).replace(/^./, "…")] });
});
