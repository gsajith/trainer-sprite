// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";
import { ago, SpritesBox } from "./box";

vi.mock("../lineup/edge", () => ({ Edge: () => null })); // needs a canvas, which the fake DOM doesn't have
beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));

const HOUR = 60;
const DAY = 24 * HOUR;

test.each([[0.9, "Just now"], [1, "1 min ago"], [59.9, "59 min ago"], [HOUR, "1 hr ago"], [DAY - 1, "23 hr ago"], [DAY, "1 day ago"], [30 * DAY - 1, "29 days ago"], [30 * DAY, "1 mo ago"], [365 * DAY - 1, "12 mo ago"], [365 * DAY, "1 yr ago"], [900 * DAY, "2 yr ago"]])("%d minutes are %s", (minutes, words) => {
  expect(ago(minutes)).toBe(words);
});

/** Three sprites in a row that is twice as wide as what shows of it. Gives whether a press on the first gets through. */
async function row() {
  const body = document.createElement("div");
  await act(async () => createRoot(body).render(createElement(SpritesBox, { sprites: ["1", "2", "3"].map((run) => ({ run, sprite: "data:,", minutes: 0 })) })));
  const list = body.querySelector("ul")!;
  Object.defineProperties(list, { scrollWidth: { value: 600 }, clientWidth: { value: 300 }, setPointerCapture: { value: () => {} }, scrollTo: { value: () => {} } });
  [...list.children].forEach((one, i) => Object.defineProperty(one, "offsetLeft", { value: i * 200 }));
  const link = list.querySelector("a")!;
  const mouse = (type: string, clientX: number) => act(async () => void link.dispatchEvent(new PointerEvent(type, { clientX, pointerType: "mouse", button: 0, bubbles: true })));
  const click = async () => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }); // in a new tab, so that no router is asked
    await act(async () => void link.dispatchEvent(event));
    return !event.defaultPrevented;
  };
  return { list, link, mouse, click };
}

test("a press on a sprite opens its page, and pulling the row doesn't", async () => {
  const { list, link, mouse, click } = await row();
  expect(link.getAttribute("href")).toBe("/sprite/1");
  await mouse("pointerdown", 200);
  await mouse("pointermove", 198); // a hand is never quite still
  await mouse("pointerup", 198);
  expect(await click()).toBe(true);

  await mouse("pointerdown", 200);
  await mouse("pointermove", 100);
  expect(list.scrollLeft).toBe(100);
  await mouse("pointerup", 100);
  expect(await click()).toBe(false);

  await mouse("pointerdown", 200);
  await mouse("pointerup", 200);
  expect(await click()).toBe(true);
});
