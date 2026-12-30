// What can stand behind the sprite in the picture, besides a photo. All of it is the site's own art or drawn here, in large pixels.
import { PALETTES } from "@/lib/palette";
import { type Box, firstMeadow, MEADOW, meadowBox } from "@/lib/scene";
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
/** Draws the whole meadow for a picture of this size, which only decides where the gap in the fence is. */
type Draw = (picture: Size) => Pixels;

const PARTS = { day: { strip, front, grass, fence, stars: undefined }, night: { strip: stripNight, front: frontNight, grass: grassNight, fence: fenceNight, stars } };
const HORIZON = 72; // the row in the strip of 100 where the grass starts

/** The site's meadow, by day or at night, once its pictures are there. Nothing if one of them doesn't load. */
async function meadow(time: "day" | "night"): Promise<Draw | undefined> {
  const colors = PALETTES[time];
  const parts = Object.fromEntries(await Promise.all(Object.entries(PARTS[time]).map(async ([name, part]) => [name, part && (await readPixels(part.src))] as const)));
  if (Object.entries(PARTS[time]).some(([name, part]) => part && !parts[name])) return;
  return (picture) => {
    const { width, height } = MEADOW;
    const drawn = plain(MEADOW, colors.skyHigh);
    const top = MEADOW.horizon - HORIZON;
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
    const seen = meadowBox(firstMeadow(picture), picture); // the fence leaves the middle of the first view free
    put(parts.fence, seen.x - 16, MEADOW.horizon - 13);
    put(parts.fence, seen.x + seen.width - 26, MEADOW.horizon - 13);
    tile(parts.front, top, top + 1);
    return drawn;
  };
}

export const loadScenery = async (): Promise<Record<Scenery, Draw | undefined>> => {
  const [day, night] = await Promise.all([meadow("day"), meadow("night")]);
  return { meadow: day, night };
};

/** This part of the meadow. */
export function part({ width: wide, data }: Pixels, { x, y, width, height }: Box): Pixels {
  const cut = plain({ width, height });
  for (let row = 0; row < height; row++) cut.data.set(data.subarray(((y + row) * wide + x) * 4, ((y + row) * wide + x + width) * 4), row * width * 4);
  return cut;
}

/** For the plain background. */
export const COLORS = [c.skyHigh, c.leaf, c.buy, c.coral, "#f5a9c4", c.screen, c.lit];
