// What can stand behind the sprite in the editor's picture, besides a photo. All of it is the site's own art or drawn here.
import { PALETTES } from "@/lib/palette";
import type { Size } from "@/lib/sprite-size";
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
type Draw = (context: CanvasRenderingContext2D, size: Size) => void;
export type Scenery = "meadow" | "night" | "grid" | "curtain" | "dots";

const PARTS = { day: { strip, front, grass, fence, stars: undefined }, night: { strip: stripNight, front: frontNight, grass: grassNight, fence: fenceNight, stars } };
const ART = 6; // one drawn pixel of the meadow
const HORIZON = 72; // its row in the strip of 100 where the grass starts

/** The site's meadow, by day or at night, once its pictures are there. */
async function meadow(time: "day" | "night"): Promise<Draw> {
  const colors = PALETTES[time];
  const parts = Object.fromEntries(await Promise.all(Object.entries(PARTS[time]).map(async ([name, part]) => [name, part && (await load(part.src))] as const)));
  return (context, { width, height }) => {
    context.imageSmoothingEnabled = false;
    const top = Math.round(height * 0.58) - HORIZON * ART;
    const put = (picture: HTMLImageElement | null | undefined, x: number, y: number) => picture && context.drawImage(picture, x, y, picture.naturalWidth * ART, picture.naturalHeight * ART);
    const across = (picture: HTMLImageElement | null | undefined, y: number) => {
      const wide = (picture?.naturalWidth ?? 0) * ART;
      if (wide) for (let x = Math.round(width / 2 - wide / 2) - (width > wide ? wide : 0); x < width; x += wide) put(picture, x, y);
    };
    context.fillStyle = colors.skyHigh;
    context.fillRect(0, 0, width, height);
    if (parts.stars) for (let y = top - parts.stars.naturalHeight * ART; y > -parts.stars.naturalHeight * ART; y -= parts.stars.naturalHeight * ART) for (let x = 0; x < width; x += parts.stars.naturalWidth * ART) put(parts.stars, x, y);
    across(parts.strip, top);
    context.fillStyle = colors.leaf;
    context.fillRect(0, top + 100 * ART, width, height);
    for (let y = top + 100 * ART; parts.grass && y < height; y += parts.grass.naturalHeight * ART) for (let x = 0; x < width; x += parts.grass.naturalWidth * ART) put(parts.grass, x, y);
    put(parts.fence, -16 * ART, top + (HORIZON - 13) * ART);
    put(parts.fence, width - 26 * ART, top + (HORIZON - 13) * ART);
    across(parts.front, top);
  };
}

/** The machine's own screen. */
const grid: Draw = (context, { width, height }) => {
  context.fillStyle = c.screen;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "rgb(255 255 255 / 0.05)";
  for (let x = 45; x < width; x += 90) context.fillRect(x, 0, 4, height);
  for (let y = 45; y < height; y += 90) context.fillRect(0, y, width, 4);
};

/** A photo booth's curtain. Each fold is a row of bars, and its hem goes up and down with them. */
const curtain: Draw = (context, { width, height }) => {
  const bar = 20;
  const folds = [c.coralDark, "#a82e40", c.coral, "#d2495b", c.coral, "#a82e40"];
  context.fillStyle = c.rim;
  context.fillRect(0, 0, width, height);
  for (let i = 0; i * bar < width; i++) {
    context.fillStyle = folds[i % folds.length];
    context.fillRect(i * bar, 0, bar, height);
  }
};

const dots: Draw = (context, { width, height }) => {
  const [step, unit] = [120, 12];
  context.fillStyle = c.buy;
  context.fillRect(0, 0, width, height);
  context.fillStyle = c.warn;
  for (let row = 0; row * step < height + step; row++)
    for (let x = (row % 2) * step; x < width + step; x += step * 2) {
      const y = row * step;
      context.fillRect(x - unit * 2, y - unit, unit * 4, unit * 2);
      context.fillRect(x - unit, y - unit * 2, unit * 2, unit * 4);
    }
};

export const loadScenery = async (): Promise<Record<Scenery, Draw>> => {
  const [day, night] = await Promise.all([meadow("day"), meadow("night")]);
  return { meadow: day, night, grid, curtain, dots };
};

/** For the plain background. */
export const COLORS = [c.skyHigh, c.leaf, c.buy, c.coral, "#f5a9c4", c.screen, c.lit];
