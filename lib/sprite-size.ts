import type { CSSProperties } from "react";

/** In the sprite's own pixels. */
export type Size = { width: number; height: number };

const PNG = "data:image/png;base64,";

/** A sprite's size, from the start of its PNG. The site hands every sprite out as a data URL, so nothing has to load first. 0 by 0 when it isn't a PNG's. */
export function spriteSize(sprite: string): Size {
  const start = sprite.startsWith(PNG) ? atob(sprite.slice(PNG.length, PNG.length + 32)) : ""; // 24 bytes, and the size is the last 8
  const number = (at: number) => [0, 1, 2, 3].reduce((sum, i) => sum * 256 + start.charCodeAt(at + i), 0) || 0;
  return { width: number(16), height: number(20) };
}

/** Whether a sprite is larger than one person's ever is, 80 by 80. */
export const isGroup = ({ width, height }: Size) => width > 80 || height > 80;

/** Wider than four people's ever is, 144. On a narrow window whose screen has one pixel to a CSS pixel, such a sprite can't have a whole one for each of its own. */
export const isLarge = ({ width }: Size) => width > 160;

/** For the styles, which multiply it by the size of one of the sprite's pixels. */
export const sized = ({ width, height }: Size) => ({ "--columns": width, "--rows": height }) as CSSProperties;
