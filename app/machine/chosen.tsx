import { useCallback, useLayoutEffect, useRef } from "react";
import type { Box } from "@/lib/jev";
import { cropPosition } from "./crop";
import styles from "./machine.module.css";

/** How many dashes and gaps go round a spot of this size, about as long as those of the empty spot's own border. It is always whole pairs, so the line has no seam. 40 is what the round corners and the line's own width take off, and 14 is one dash and one gap. */
export const dashes = (width: number, height: number) => 2 * Math.round((2 * (width + height) - 40) / 14);

/** Counts the line's length in dashes. The count holds when the spot changes its size later: the dashes only get longer. */
const count = (spot: HTMLElement | null) => spot?.querySelector("rect")!.setAttribute("pathLength", String(dashes(spot.offsetWidth, spot.offsetHeight)));

type Props = {
  photo: string;
  /** Where in the photo the person is, so that they show. Without it the styles say which part does. */
  person?: Box;
  /** The one before, on its way out of an empty spot. */
  old?: boolean;
  leaves?: boolean;
  /** It was on screen just before, so it must not come in late. */
  sync?: boolean;
};

/** The visitor's photo in the whole of its spot, with a line round it that the spot's dashes grow into. Another photo in its place keeps the line. */
export function Chosen({ photo, person, old, leaves, sync }: Props) {
  const spot = useRef<HTMLSpanElement>(null);
  const place = useCallback(() => {
    const { offsetWidth: width, offsetHeight: height } = spot.current!.parentElement!; // the frame, because a move changes the spot's own size
    const picture = spot.current!.querySelector("img")!;
    // On the picture itself, because a visit's recording leaves pictures out whole (lib/posthog.ts), and this says something about the photo.
    picture.style.objectPosition = cropPosition(person, { width: picture.naturalWidth, height: picture.naturalHeight }, { width, height });
  }, [person]);

  useLayoutEffect(() => count(spot.current), []);
  // Before the first paint, and before the machine measures the photo for the move (machine.tsx).
  useLayoutEffect(() => {
    place();
    if (!person) return;
    const sizes = new ResizeObserver(place);
    sizes.observe(spot.current!.parentElement!);
    return () => sizes.disconnect();
  }, [place, person]);

  return (
    <span ref={spot} className={styles.chosen} data-photo data-old={old} data-leaves={leaves}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file */}
      <img key={photo} src={photo} alt={old ? "" : "Your photo"} className={styles.photo} onLoad={place} decoding={sync ? "sync" : undefined} />
      <svg className={styles.edge} aria-hidden="true">
        <rect />
      </svg>
    </span>
  );
}
