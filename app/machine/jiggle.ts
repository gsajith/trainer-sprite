import { type RefObject, useEffect, useEffectEvent, useRef } from "react";
import type { Size } from "@/lib/sprite-size";
import { useLook } from "../lineup/lineup";
import { SPARE, type Stage } from "./move";
import { drawPicture, type Picture, type Placed } from "./picture";
import { isStill } from "./reshape";

type Props = {
  canvas: RefObject<HTMLCanvasElement | null>;
  picture?: Picture;
  /** What has corners or a frame around it, which stay while the sprite jumps. */
  selected?: Placed | "behind";
  shown?: Size;
  stage?: Stage;
  /** All of the picture is there, and its sprite can be moved. */
  ready: boolean;
  /** The visitor has done something with the sprite, so it needs no hint anymore. */
  touched: boolean;
};

/** A hint that the sprite can be moved: left alone, it jumps a little, a few times. Only on the page: neither its place nor a file changes. */
export function useJiggle({ canvas, picture, selected, shown, stage, ready, touched }: Props) {
  const { jiggleAfter, jiggleEvery, jiggles, jiggleTime, jiggleHeight, jiggleHops } = useLook().look;
  const arrived = useRef(stage === "arrive");
  const over = useRef(false);
  const done = useRef(0);

  /** Draws the sprite this many of its own pixels higher. */
  const draw = useEffectEvent((up: number) => {
    if (!canvas.current || !picture || !shown?.width) return; // gone when the visitor leaves in the middle of a jump
    // The sprite is the only sticker, because a buddy ends the hint.
    const stickers = picture.stickers.map((one) => ({ ...one, place: { ...one.place, y: one.place.y - (up * one.place.times) / picture.size.height } }));
    drawPicture(canvas.current, up ? { ...picture, stickers } : picture, shown, selected);
  });

  useEffect(() => {
    if (touched) over.current = true;
    if (over.current || stage || !ready || isStill()) return;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout>;
    const jump = () => {
      const start = performance.now();
      const go = () => {
        const at = Math.min((performance.now() - start) / jiggleTime, 1);
        draw(at < 1 ? jiggleHeight * Math.abs(Math.sin(Math.PI * jiggleHops * at)) * (1 - at) : 0); // each hop lower than the one before
        frame = at < 1 ? requestAnimationFrame(go) : 0;
      };
      go();
      if (++done.current < jiggles) timer = setTimeout(jump, jiggleEvery);
    };
    if (done.current < jiggles) timer = setTimeout(jump, Math.max(jiggleAfter - (arrived.current ? SPARE : 0), 0));
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (frame) draw(0);
    };
  }, [touched, stage, ready, jiggleAfter, jiggleEvery, jiggles, jiggleTime, jiggleHeight, jiggleHops]);
}
