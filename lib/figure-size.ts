// How tall to draw the figure and how large its head, so a child isn't drawn at an adult's size.
import mannequinSizes from "./mannequin-sizes.json";
import { sprites } from "./match";
import type { Build } from "./questions";

export type FigureSize = { rows: number; headsHigh: number };

// Copied from measurements.csv beside the kept mannequins, which stay out of the repo. A new kept list
// means a new copy. A mannequin has the number of the sprite it was made from.
const SIZES: Record<string, FigureSize & { upright: boolean }> = mannequinSizes;

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

/**
 * The matched mannequin's own size. The build decides instead when no mannequin is matched, or when only
 * one of the two is a child, as when the match looked at the adult beside one. Then it is the middle size
 * of the upright kept mannequins of that build. Only one of those is broad.
 */
export function figureSize(build: Build, mannequin?: string): FigureSize {
  const kept = sprites().flatMap((sprite) => (SIZES[sprite.id] ? { ...sprite, ...SIZES[sprite.id] } : []));
  const matched = kept.find(({ id }) => id === mannequin);
  if (matched && (matched.build === "child") === (build === "child")) return { rows: matched.rows, headsHigh: matched.headsHigh };
  const alike = kept.filter((one) => one.build === build && one.upright);
  return { rows: middle(alike.map(({ rows }) => rows)), headsHigh: middle(alike.map(({ headsHigh }) => headsHigh)) };
}
