// What can stand behind the sprite in the picture, besides a photo. All of it is the site's own art or drawn here, in large pixels.
import { PALETTES } from "@/lib/palette";
import type { Size } from "@/lib/sprite-size";
import { lay, type Pixels } from "@/lib/sticker";
import fence from "../lineup/meadow/fence.png";
import fenceNight from "../lineup/meadow/fence-night.png";
import grass from "../lineup/meadow/grass.png";
import grassNight from "../lineup/meadow/grass-night.png";
import front from "../lineup/meadow/meadow-front.png";
import frontNight from "../lineup/meadow/meadow-front-night.png";
import strip from "../lineup/meadow/meadow.png";
import stripNight from "../lineup/meadow/meadow-night.png";
import stars from "../lineup/meadow/stars-night.png";
import { plain, readPixels } from "./picture";

const c = PALETTES.day;
export type Scenery = "meadow" | "night";
/** Draws a picture of this size, in which one pixel is `unit` of the finished picture's. */
type Backdrop = { unit: number; draw: (size: Size) => Pixels };

const PARTS = { day: { strip, front, grass, fence, stars: undefined }, night: { strip: stripNight, front: frontNight, grass: grassNight, fence: fenceNight, stars } };
const HORIZON = 72; // the row in the strip of 100 where the grass starts

/** The site's meadow, by day or at night, once its pictures are there. Nothing if one of them doesn't load. */
async function meadow(time: "day" | "night"): Promise<Backdrop | undefined> {
  const colors = PALETTES[time];
  const parts = Object.fromEntries(await Promise.all(Object.entries(PARTS[time]).map(async ([name, part]) => [name, part && (await readPixels(part.src))] as const)));
  if (Object.entries(PARTS[time]).some(([name, part]) => part && !parts[name])) return;
  const draw: Backdrop["draw"] = (size) => {
    const { width, height } = size;
    const drawn = plain(size, colors.skyHigh);
    const top = Math.round(height * 0.58) - HORIZON;
    const put = (pixels: Pixels | undefined, x: number, y: number) => pixels && lay(drawn, { pixels, x, y, times: 1 });
    /** Side by side from the middle out, and down to `end`. */
    const tile = (picture: Pixels | undefined, from: number, end: number) => {
      if (!picture) return;
      const { width: wide, height: high } = picture;
      const left = Math.round((width - wide) / 2);
      for (let y = from; y < end; y += high) for (let x = left - Math.ceil(Math.max(0, left) / wide) * wide; x < width; x += wide) put(picture, x, y);
    };
    if (parts.stars) tile(parts.stars, top - Math.ceil(top / parts.stars.height) * parts.stars.height, top);
    tile(parts.strip, top, top + 1);
    put(plain({ width, height: Math.max(0, height - top - 100) }, colors.leaf), 0, top + 100);
    tile(parts.grass, top + 100, height);
    put(parts.fence, -16, top + HORIZON - 13);
    put(parts.fence, width - 26, top + HORIZON - 13);
    tile(parts.front, top, top + 1);
    return drawn;
  };
  return { unit: 6, draw };
}

export const loadScenery = async (): Promise<Record<Scenery, Backdrop | undefined>> => {
  const [day, night] = await Promise.all([meadow("day"), meadow("night")]);
  return { meadow: day, night };
};

/** The backdrop in its own large pixels, enough of them to fill the picture. */
export const sceneryPixels = ({ unit, draw }: Backdrop, picture: Size) => draw({ width: Math.ceil(picture.width / unit), height: Math.ceil(picture.height / unit) });

/** For the plain background. */
export const COLORS = [c.skyHigh, c.leaf, c.buy, c.coral, "#f5a9c4", c.screen, c.lit];
