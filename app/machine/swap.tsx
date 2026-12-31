"use client";

import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { isStill } from "./reshape";
import styles from "./swap.module.css";

/** How long the two take to change places, in milliseconds. */
export const SWAP = 380;

/** Two sets of controls, one in place of the other: the first goes out to the left as the next comes in from the right, and the way back is the same the other way. */
export function Swap({ second, first, next }: { /** The next one is there. */ second: boolean; first: ReactNode; next: ReactNode }) {
  const [shown, setShown] = useState(second);
  const [moves, setMoves] = useState(false);
  if (second !== shown) {
    setShown(second);
    setMoves(!isStill());
  }
  const place = useRef<HTMLDivElement>(null);
  const high = useRef(0);
  useLayoutEffect(() => {
    // One of the two can be taller.
    const [before, now] = [high.current, place.current!.querySelector<HTMLElement>(":scope > :not([inert])")!.offsetHeight];
    high.current = now;
    if (!moves) return;
    if (before !== now) place.current!.animate({ height: [`${before}px`, `${now}px`] }, { duration: SWAP, easing: "ease-in-out" });
    const timer = setTimeout(() => setMoves(false), SWAP);
    return () => clearTimeout(timer);
  }, [second, moves]);
  return (
    <div ref={place} className={styles.swap} data-moves={moves || undefined} data-second={second} style={{ "--swap": `${SWAP}ms` } as CSSProperties}>
      {!second || moves ? <div inert={second}>{first}</div> : null}
      {second || moves ? <div inert={!second}>{next}</div> : null}
    </div>
  );
}
