// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GROW, LastPill, Pill, SHRINK } from "./pill";

let still: boolean;
/** What moved on each pill's outside: "comes" and "goes" with the pill itself, "words" as they change. */
let moves: string[];
let root: Root;
let body: HTMLElement;
beforeEach(() => {
  [still, moves] = [false, []];
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: still }));
  Object.assign(Element.prototype, {
    animate(this: Element, frames: object) {
      if (this.matches("[data-pill]")) moves.push(frames === GROW ? "comes" : frames === SHRINK ? "goes" : "words");
      return {};
    },
  });
  body = document.body.appendChild(document.createElement("div"));
  root = createRoot(body);
});
afterEach(async () => {
  await act(async () => root.unmount());
  body.remove();
  vi.unstubAllGlobals();
});

const last = { current: undefined };
/** `key` stands for the machine it is on: another key is a new pill in the same place. */
const show = (key: string, props: { children: string; gone?: boolean; off?: boolean }) => act(async () => root.render(createElement(LastPill, { value: last }, createElement(Pill, { key, ...props }))));
const pill = () => body.querySelector<HTMLElement>("[data-pill]")!;
/** Its words now, without the ones that fade away. */
const words = () => pill().firstElementChild!.textContent;

test("a pill that follows another changes its words in place, also on the next machine", async () => {
  await show("input", { children: "Change" });
  await show("input", { children: "Back" });
  expect([words(), moves]).toEqual(["Back", ["words"]]);
  await show("output", { children: "New photo" });
  expect([words(), moves]).toEqual(["New photo", ["words", "words"]]);
  expect(pill().dataset.stays).toBe(""); // so the finished screen doesn't bring it in anew (entrance.tsx)
});

test("a pill that goes keeps its words, and one that nothing stood before comes in", async () => {
  await show("input", { children: "Back" });
  await show("input", { children: "Change", gone: true });
  expect([words(), pill().inert, moves]).toEqual(["Back", true, ["goes"]]);
  await show("input", { children: "Change" });
  expect([words(), pill().inert, moves]).toEqual(["Change", false, ["goes", "comes"]]);
  expect(pill().dataset.stays).toBeUndefined();
});

test("while it is off it stands there and can't be pressed", async () => {
  await show("input", { children: "Change" });
  await show("input", { children: "Change", off: true });
  expect([pill().inert, pill().dataset.gone, moves]).toEqual([true, undefined, []]);
});

test("nothing moves for somebody who asked for that", async () => {
  still = true;
  await show("input", { children: "Change" });
  await show("input", { children: "Back" });
  await show("input", { children: "Back", gone: true });
  expect(moves).toEqual([]);
});
