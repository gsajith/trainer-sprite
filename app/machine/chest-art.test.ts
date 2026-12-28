// The real chest painter on canvases that only write down what is painted on them. chest.test.ts fakes the painter.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CANVAS, chestPainter } from "./chest-art";

type Cell = [color: string, x: number, y: number, width: number, height: number];
type Fake = { width: number; height: number; getContext: () => { cells: () => Cell[] } };

/** A canvas that keeps every fillRect, its own and those of the canvases drawn onto it. */
function canvas(width = 0, height = 0) {
  let cells: Cell[] = [];
  const element: Fake = { width, height, getContext: () => context };
  const context = {
    canvas: element,
    fillStyle: "",
    fillRect: (x: number, y: number, w: number, h: number) => void cells.push([context.fillStyle, x, y, w, h]),
    clearRect: () => void (cells = []),
    drawImage: (from: Fake, left: number, top: number) => {
      for (const [color, x, y, w, h] of from.getContext().cells()) cells.push([color, x + left, y + top, w, h]);
    },
    cells: () => cells,
  };
  return context;
}

beforeEach(() => void vi.stubGlobal("document", { createElement: () => canvas().canvas }));
afterEach(() => void vi.unstubAllGlobals());

// A wanted change to the look updates these in the same commit.
test.each([
  [25, "67283bba52aef03716cc77c1ad6bc6279b0394bd64b2467e100ca91096bfb375"],
  [12, "5e6670dea264de7cc0f6c3833cbce39e603fd9ebe61dfc75458dbe29a812655a"],
  [0, "cf1c5abd9b70a1c2c2cc9e06398261369616d55eb5a1b6f12a994ea88860a431"],
])("the chest with %i coins is drawn as before", (coins, hash) => {
  const context = canvas(CANVAS.width, CANVAS.height);
  chestPainter()(context as unknown as CanvasRenderingContext2D, coins, []);
  expect(createHash("sha256").update(JSON.stringify(context.cells())).digest("hex")).toBe(hash);
});

// Asking more than once froze a slow phone for seconds.
test("painting the chest asks each shape about a cell at most once", () => {
  const shapes: Map<string, number>[] = [];
  chestPainter((inside) => {
    const asked = new Map<string, number>();
    shapes.push(asked);
    return (x, y) => {
      asked.set(`${x},${y}`, (asked.get(`${x},${y}`) ?? 0) + 1);
      return inside(x, y);
    };
  });
  expect(shapes.length).toBeGreaterThan(0);
  expect(shapes.reduce((most, asked) => Math.max(most, ...asked.values()), 0)).toBe(1);
});
