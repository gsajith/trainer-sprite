import { useEffect, useLayoutEffect, useRef } from "react";
import { isStill } from "./reshape";
import styles from "./machine.module.css";

/** How many dashes and gaps go round a spot of this size, about as long as those of the empty spot's own border. It is always whole pairs, so the line has no seam. 40 is what the round corners and the line's own width take off, and 14 is one dash and one gap. */
export const dashes = (width: number, height: number) => 2 * Math.round((2 * (width + height) - 40) / 14);

/** Counts the line's length in dashes. The count holds when the spot changes its size later: the dashes only get longer. */
const count = (spot: HTMLElement | null) => spot?.querySelector("rect")!.setAttribute("pathLength", String(dashes(spot.offsetWidth, spot.offsetHeight)));

type Props = {
  photo: string;
  /** The one before, on its way out of an empty spot. */
  old?: boolean;
  leaves?: boolean;
  /** It was on screen just before, or moves from its first frame on, so it must not come in late. */
  sync?: boolean;
  /** A light looks it over while the sprite is made, and goes as that `ends`. */
  scan?: "runs" | "ends";
};

/** How tall the light is, as in the styles, and how long it takes from edge to edge, in milliseconds. */
const BEAM = 26;
const PASS = 1500;

/** A light that goes down the photo and up again, off each edge. When it `ends` it hurries off the edge it was going to. */
function Scan({ ends }: { ends: boolean }) {
  const beam = useRef<HTMLSpanElement>(null);
  const move = useRef<Animation>(undefined);
  const last = useRef(ends);
  useEffect(() => {
    if (isStill() || last.current) return;
    let down = true;
    const pass = () => {
      const high = beam.current!.parentElement!.offsetHeight;
      const turn = down ? "" : " scaleY(-1)";
      const way = [`translateY(${-BEAM}px)${turn}`, `translateY(${high}px)${turn}`];
      move.current = beam.current!.animate({ transform: down ? way : way.reverse() }, { duration: PASS, easing: `steps(${Math.round((high + BEAM) / 4)})` });
      move.current.onfinish = () => {
        down = !down;
        if (!last.current) pass();
      };
    };
    pass();
    return () => move.current?.cancel();
  }, []);
  useEffect(() => {
    last.current = ends;
    if (ends) move.current?.updatePlaybackRate(2.5);
  }, [ends]);
  return (
    <span className={styles.scan} aria-hidden="true">
      <span ref={beam} className={styles.beam} />
    </span>
  );
}

/** The visitor's photo in the whole of its spot, with a line round it that the spot's dashes grow into. Another photo in its place keeps the line. */
export function Chosen({ photo, old, leaves, sync, scan }: Props) {
  const spot = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => count(spot.current), []);

  return (
    <span ref={spot} className={styles.chosen} data-photo data-old={old} data-leaves={leaves}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file */}
      <img key={photo} src={photo} alt={old ? "" : "Your photo"} className={styles.photo} decoding={sync ? "sync" : undefined} />
      {scan ? <Scan ends={scan === "ends"} /> : null}
      <svg className={styles.edge} aria-hidden="true">
        <rect />
      </svg>
    </span>
  );
}

/** The empty spot's dashes, drawn the same way as the line round a photo, so the two hand over without a change in the dashes. */
export function Dashes() {
  const spot = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => count(spot.current), []);

  return (
    <span ref={spot} className={styles.dashes} aria-hidden="true">
      <svg className={styles.edge}>
        <rect />
      </svg>
    </span>
  );
}
