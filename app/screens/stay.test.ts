import { Children, createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { LOOK } from "@/lib/look";
import { Slot } from "../machine/slot";
import { stay } from "./stay";
import { Tuner } from "./tuner";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/screens", useSearchParams: () => new URLSearchParams() }));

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

test.each<[string, string[], boolean]>([
  ["a button beside the machine, such as Delete,", ["button"], true],
  ["an outline or shadow key on the machine's screen", ["button", "[data-screen]"], false],
])("on another page %s gets no click: %j, %j", (_, found, swallowed) => {
  const event = click(found);
  stay(event, true);
  expect(event.preventDefault.mock.calls.length > 0).toBe(swallowed);
  expect(event.stopPropagation.mock.calls.length > 0).toBe(swallowed);
});

test("the slot marks its buy key for that", () => {
  const buy = createElement("button", null, "buy");
  expect(renderToStaticMarkup(createElement(Slot, { left: 0, spending: false, buy, look: LOOK }))).toMatch(/data-buy="true"><button>buy/);
});

test("the tuning page puts that guard on its screen", () => {
  type Props = { children?: ReactNode; onClickCapture?: (event: unknown) => void };
  const guards = (node: ReactNode): NonNullable<Props["onClickCapture"]>[] =>
    Children.toArray(node).flatMap((one) => (isValidElement<Props>(one) ? [...(one.props.onClickCapture ? [one.props.onClickCapture] : []), ...guards(one.props.children)] : []));
  const you = { photo: "data:,", sprite: "data:," };
  let tree: ReactNode;
  // Called inside a render, so that its hooks work and what it returns can be read.
  renderToStaticMarkup(createElement(() => ((tree = Tuner({ pairs: [], you, groups: { wide: you, square: you, tall: you }, fonts: {} })), null)));
  const event = click(["button", "[data-buy]"]);
  guards(tree).forEach((guard) => guard(event));
  expect(event.stopPropagation).toHaveBeenCalled();
});
