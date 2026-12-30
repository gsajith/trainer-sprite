// What can stand behind the sprite in the picture, besides a photo. All of it is the site's own art or drawn here, in large pixels.
import { PALETTES } from "@/lib/palette";
import type { Size } from "@/lib/sprite-size";
import type { Pixels } from "@/lib/sticker";
import { load } from "../lineup/figure";
import fence from "../lineup/meadow/fence.png";
import fenceNight from "../lineup/meadow/fence-night.png";
import grass from "../lineup/meadow/grass.png";
import grassNight from "../lineup/meadow/grass-night.png";
import front from "../lineup/meadow/meadow-front.png";
import frontNight from "../lineup/meadow/meadow-front-night.png";
import strip from "../lineup/meadow/meadow.png";
import stripNight from "../lineup/meadow/meadow-night.png";
import stars from "../lineup/meadow/stars-night.png";

const c = PALETTES.day;
export type Scenery = "meadow" | "night" | "grid" | "curtain" | "dots";
/** Draws on a canvas where one pixel is `unit` of the picture's, and is told that canvas's size. */
type Backdrop = { unit: number; draw: (context: CanvasRenderingContext2D, size: Size) => void };

const PARTS = { day: { strip, front, grass, fence, stars: undefined }, night: { strip: stripNight, front: frontNight, grass: grassNight, fence: fenceNight, stars } };
const HORIZON = 72; // the row in the strip of 100 where the grass starts

/** The site's meadow, by day or at night, once its pictures are there. */
async function meadow(time: "day" | "night"): Promise<Backdrop> {
  const colors = PALETTES[time];
  const parts = Object.fromEntries(await Promise.all(Object.entries(PARTS[time]).map(async ([name, part]) => [name, part && (await load(part.src))] as const)));
  const draw: Backdrop["draw"] = (context, { width, height }) => {
    const top = Math.round(height * 0.58) - HORIZON;
    const put = (picture: HTMLImageElement | null | undefined, x: number, y: number) => picture && context.drawImage(picture, x, y);
    /** Side by side from the middle out, and down to `end`. */
    const tile = (picture: HTMLImageElement | null | undefined, from: number, end: number) => {
      if (!picture) return;
      const { naturalWidth: wide, naturalHeight: high } = picture;
      const left = Math.round((width - wide) / 2);
      for (let y = from; y < end; y += high) for (let x = left - Math.ceil(Math.max(0, left) / wide) * wide; x < width; x += wide) put(picture, x, y);
    };
    context.fillStyle = colors.skyHigh;
    context.fillRect(0, 0, width, height);
    if (parts.stars) tile(parts.stars, top - Math.ceil(top / parts.stars.naturalHeight) * parts.stars.naturalHeight, top);
    tile(parts.strip, top, top + 1);
    context.fillStyle = colors.leaf;
    context.fillRect(0, top + 100, width, height);
    tile(parts.grass, top + 100, height);
    put(parts.fence, -16, top + HORIZON - 13);
    put(parts.fence, width - 26, top + HORIZON - 13);
    tile(parts.front, top, top + 1);
  };
  return { unit: 6, draw };
}

/** The machine's own screen. */
const grid: Backdrop = {
  unit: 5,
  draw(context, { width, height }) {
    context.fillStyle = c.screen;
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#2b3153";
    for (let x = 9; x < width; x += 18) context.fillRect(x, 0, 1, height);
    for (let y = 9; y < height; y += 18) context.fillRect(0, y, width, 1);
  },
};

/** A photo booth's curtain, in folds. */
const curtain: Backdrop = {
  unit: 20,
  draw(context, { width, height }) {
    const fold = [c.coralDark, "#a82e40", c.coral, "#d2495b", c.coral, "#a82e40"];
    for (let x = 0; x < width; x++) {
      context.fillStyle = fold[x % fold.length];
      context.fillRect(x, 0, 1, height);
    }
  },
};

const dots: Backdrop = {
  unit: 12,
  draw(context, { width, height }) {
    context.fillStyle = c.buy;
    context.fillRect(0, 0, width, height);
    context.fillStyle = c.warn;
    for (let row = 0; row * 10 < height + 2; row++)
      for (let x = (row % 2) * 10; x < width + 2; x += 20) {
        context.fillRect(x - 2, row * 10 - 1, 4, 2);
        context.fillRect(x - 1, row * 10 - 2, 2, 4);
      }
  },
};

export const loadScenery = async (): Promise<Record<Scenery, Backdrop>> => {
  const [day, night] = await Promise.all([meadow("day"), meadow("night")]);
  return { meadow: day, night, grid, curtain, dots };
};

/** The backdrop in its own large pixels, enough of them to fill the picture. */
export function sceneryPixels({ unit, draw }: Backdrop, picture: Size): Pixels {
  const size = { width: Math.ceil(picture.width / unit), height: Math.ceil(picture.height / unit) };
  const context = Object.assign(document.createElement("canvas"), size).getContext("2d", { willReadFrequently: true })!;
  draw(context, size);
  return { ...size, data: context.getImageData(0, 0, size.width, size.height).data as Pixels["data"] };
}

/** For the plain background. */
export const COLORS = [c.skyHigh, c.leaf, c.buy, c.coral, "#f5a9c4", c.screen, c.lit];
