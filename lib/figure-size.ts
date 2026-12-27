// How tall to draw the figure and how large its head, so a child isn't drawn at an adult's size.
import mannequinSizes from "./mannequin-sizes.json";
import { sprites } from "./match";
import type { Build } from "./questions";

export type FigureSize = { rows: number; headsHigh: number };

// Copied from measurements.csv beside the kept mannequins, which stay out of the repo. A new kept list
// means a new copy. A mannequin has the number of the sprite it was made from.
const SIZES: Record<string, FigureSize & { upright: boolean }> = mannequinSizes;

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** The matched mannequin's own size. With none matched, the middle size of the upright kept ones of the same build. */
export function figureSize(build: Build, mannequin?: string): FigureSize {
  const matched = mannequin && SIZES[mannequin];
  if (matched) return { rows: matched.rows, headsHigh: matched.headsHigh };
  const alike = sprites()
    .filter((sprite) => sprite.build === build && SIZES[sprite.id]?.upright)
    .map(({ id }) => SIZES[id]);
  return { rows: middle(alike.map(({ rows }) => rows)), headsHigh: middle(alike.map(({ headsHigh }) => headsHigh)) };
}
