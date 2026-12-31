import { type RefObject, useEffectEvent, useLayoutEffect, useRef } from "react";
import type { Look } from "@/lib/look";
import { useLook } from "../lineup/lineup";
import { CHEST_GOES } from "./buy";
import { isStill } from "./reshape";

const turned = (degrees: number) => `perspective(700px) rotateX(${degrees}deg)`;
/**
 * Edge-on they are hidden: Safari doesn't draw a tile at 90 degrees and leaves it as it was just before. They are so from 89 degrees on, because an animation
 * that has ended can stand a rounding error before its end there.
 */
export const FLIPS_AWAY: Keyframe[] = [
  { transform: turned(0), visibility: "visible", offset: 0 },
  { transform: turned(89), visibility: "visible", offset: 0.99 },
  { transform: turned(89), visibility: "hidden", offset: 0.99 },
  { transform: turned(90), visibility: "hidden", offset: 1 },
];
/** The way back, from the other side. */
export const FLIPS_IN: Keyframe[] = [
  { transform: turned(-90), visibility: "hidden", offset: 0 },
  { transform: turned(-89), visibility: "hidden", offset: 0.01 },
  { transform: turned(-89), visibility: "visible", offset: 0.01 },
  { transform: turned(0), visibility: "visible", offset: 1 },
];
/** How they start and stop. */
export const [AWAY, BACK] = ["cubic-bezier(0.5, 0, 0.85, 0.45)", "cubic-bezier(0.15, 0.55, 0.5, 1)"];

/** Flips the tiles away, top over bottom and one after the other. They stay away until these are cancelled. */
const flipAway = (tiles: HTMLElement[], { tileFlip, tileGap }: Look): Animation[] =>
  tiles.map((tile, i) =>
    isStill()
      ? tile.animate({ opacity: [1, 0] }, { duration: 200, fill: "forwards" })
      : tile.animate(FLIPS_AWAY, { duration: tileFlip, delay: i * tileGap, easing: AWAY, fill: "forwards" }),
  );

/** Brings them back the same way, from the other side, once the chest has gone. */
const flipBack = (tiles: HTMLElement[], { tileFlip, backGap }: Look) =>
  tiles.forEach((tile, i) =>
    isStill()
      ? tile.animate({ opacity: [0, 1] }, 200)
      : tile.animate(FLIPS_IN, { duration: tileFlip, delay: CHEST_GOES + i * backGap, easing: BACK, fill: "backwards" }),
  );

/** Flips what is in the row away while the pack keys are out, all of it but a chosen photo. `--after` tells the styles when the chest can come, just before the last tile is gone. */
export function useFlip(screen: RefObject<HTMLElement | null>, buying: boolean) {
  const { look } = useLook();
  const flips = useRef<{ tiles: HTMLElement[]; moves: Animation[] }>({ tiles: [], moves: [] });
  const seen = useRef(false); // the examples have been in view, so there is something to flip

  const flip = useEffectEvent(() => {
    if (!buying) {
      seen.current = true;
      flipBack(flips.current.tiles, look);
      flips.current = { tiles: [], moves: [] };
      return;
    }
    // The examples' inner sides, because the outer ones can still be on their last step. A phone shows only two.
    const tiles = [...screen.current!.querySelectorAll<HTMLElement>("[data-flips]")].filter((tile) => tile.offsetWidth > 0);
    const moves = flipAway(tiles, look);
    if (!seen.current) moves.forEach((move) => move.finish());
    flips.current = { tiles, moves };
    screen.current!.style.setProperty("--after", `${seen.current && !isStill() ? look.tileFlip + (tiles.length - 1) * look.tileGap - 30 : 0}ms`);
  });
  useLayoutEffect(() => {
    flip();
    return () => flips.current.moves.forEach((move) => move.cancel());
  }, [buying]);
}
