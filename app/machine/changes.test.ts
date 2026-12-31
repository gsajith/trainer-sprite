// @vitest-environment happy-dom
// While the picture changes its shape it has as many pixels as the window has for it, and as it stands still again too.
import { act, createElement, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Size } from "@/lib/sprite-size";
import { useChanges } from "./changes";

vi.mock("./picture", () => ({ drawPicture: () => {}, drawn: () => {} }));

/** How large the picture is in the page. The window's height limits it, so each shape has another width. */
const BOXES = { tall: { width: 240, height: 300 }, square: { width: 300, height: 300 }, wide: { width: 330, height: 186 } };
type Shape = keyof typeof BOXES;
const SCALE = 3;

let shape: Shape;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("getComputedStyle", ({ style }: HTMLElement) => ({ width: style.width || `${BOXES[shape].width}px`, height: style.height || `${BOXES[shape].height}px` }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ clearRect: () => {}, drawImage: () => {}, fillRect: () => {} } as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each<[Shape[], number]>([[["square"], 0], [["wide"], 0], [["square", "wide"], 200], [["wide", "tall"], 200], [["square", "square"], 410]])("from tall to %j, each %i ms after the one before, no pixel is stretched", async ([first, second], after) => {
  let change: (to: Shape) => void;
  const sizes: Size[] = [];
  function Page() {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [shown, setShown] = useState<Size>({ width: BOXES.tall.width * SCALE, height: BOXES.tall.height * SCALE });
    const [picture, setPicture] = useState({ size: BOXES.tall, behind: undefined, stickers: [] });
    const { begin } = useChanges({ canvas, picture, selected: undefined, shown, onShown: setShown, quiet: 0, arrives: false });
    change = (to) => {
      begin(to === shape ? "flip" : "shape");
      shape = to;
      setPicture({ size: BOXES[to], behind: undefined, stickers: [] });
    };
    sizes.push(shown);
    return createElement("canvas", { ref: canvas });
  }
  shape = "tall";
  const body = document.createElement("div");
  const root = createRoot(body);
  await act(async () => root.render(createElement(Page)));
  const canvas = body.querySelector("canvas")!;
  const pass = async (time: number) => {
    for (let gone = 0; gone < time; gone += 20) {
      await act(() => vi.advanceTimersByTimeAsync(20));
      if (canvas.style.width) expect(canvas.width / parseFloat(canvas.style.width)).toBeCloseTo(SCALE, 1);
    }
  };
  await act(async () => change(first));
  if (second) {
    await pass(after);
    expect(canvas.style.width).not.toBe(""); // still on its way
    await act(async () => change(second));
  }
  await pass(600);
  const { width, height } = BOXES[second ?? first];
  expect(sizes.at(-1)).toEqual({ width: width * SCALE, height: height * SCALE });
  expect(canvas.style.width).toBe("");
  await act(async () => root.unmount());
});
