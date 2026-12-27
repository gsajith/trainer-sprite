// What the /cleanup page and its route agree on (issue 74). It runs on the local dev server only.
import type { Mode } from "./generate-api";

/** One saved raw picture. The id is its place in the sprite folder, without the ending. */
export type RawPicture = { id: string; run: string; kind: Mode; model: string; name: string };

/** What the script found out about one sprite. A rule is null when only an eye can tell. */
export type Cleaned = {
  sprite: string;
  figure: [columns: number, rows: number];
  fits: boolean;
  colors: number;
  /** Columns and rows of the figure on the drawn grid, before any resize. */
  drawn: [columns: number, rows: number];
  /** The height the resize step aimed for. The figure has fewer rows when its width didn't fit. */
  wanted_rows: number;
  /** Where the figure is in the raw picture: left, top, right, bottom. */
  raw_box: [number, number, number, number];
  /** The edges of the raw picture that the figure reaches. */
  edges: string[];
  rules: Record<string, boolean | null>;
};
