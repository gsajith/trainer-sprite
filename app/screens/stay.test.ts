import { Children, createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { PackKeys } from "../machine/buy";
import { stay } from "./stay";
import { Tuner } from "./tuner";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/screens", useSearchParams: () => new URLSearchParams() }));

/** A click on something that these selectors find. */
function click(found: string[]) {
  const element = { hasAttribute: () => false, closest: (list: string): unknown => (list.split(", ").some((one) => found.includes(one)) ? element : null) };
  return { target: element as unknown as Element, preventDefault: vi.fn(), stopPropagation: vi.fn() };
}

test("on a home state a pack key gets no click", () => {
  const event = click(["button", "[data-buy]"]);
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

test("the pack keys are marked for that", () => {
  expect(renderToStaticMarkup(createElement(PackKeys, { onPack: () => {} }))).toMatch(/^<div [^>]*data-buy="true"[^>]*><button/);
});

test("the tuning page puts that guard on its screen", () => {
  type Props = { children?: ReactNode; onClickCapture?: (event: unknown) => void };
  const guards = (node: ReactNode): NonNullable<Props["onClickCapture"]>[] =>
    Children.toArray(node).flatMap((one) => (isValidElement<Props>(one) ? [...(one.props.onClickCapture ? [one.props.onClickCapture] : []), ...guards(one.props.children)] : []));
  const you = { photo: "data:,", sprite: "data:," };
  let tree: ReactNode;
  // Called inside a render, so that its hooks work and what it returns can be read.
  renderToStaticMarkup(createElement(() => ((tree = Tuner({ pairs: [], you, low: { photo: "data:,", person: { top: 0, bottom: 1, left: 0, right: 1 } }, creatures: { list: "data:,", pictures: "" }, groups: { wide: you, square: you, tall: you }, fonts: {} })), null)));
  const event = click(["button", "[data-buy]"]);
  guards(tree).forEach((guard) => guard(event));
  expect(event.stopPropagation).toHaveBeenCalled();
});
