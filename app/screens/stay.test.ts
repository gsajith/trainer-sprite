import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { LOOK } from "@/lib/look";
import { Slot } from "../machine/slot";
import { stay } from "./stay";

/** A click on something that these selectors find. */
function click(found: string[]) {
  const element = { hasAttribute: () => false, closest: (list: string): unknown => (list.split(", ").some((one) => found.includes(one)) ? element : null) };
  return { target: element as unknown as Element, preventDefault: vi.fn(), stopPropagation: vi.fn() };
}

test.each([["button"], ["[data-buy] a"]])("on a home state the buy key, a %s, gets no click", (selector) => {
  const event = click([selector, "[data-buy]"]);
  stay(event, false);
  expect(event.preventDefault).toHaveBeenCalled();
  expect(event.stopPropagation).toHaveBeenCalled();
});

test("the machine's other keys still work there", () => {
  const event = click(["button"]);
  stay(event, false);
  expect(event.stopPropagation).not.toHaveBeenCalled();
});

test("the slot marks its buy key for that", () => {
  const buy = createElement("button", null, "buy");
  expect(renderToStaticMarkup(createElement(Slot, { left: 0, spending: false, buy, look: LOOK }))).toMatch(/data-buy="true"><button>buy/);
});
