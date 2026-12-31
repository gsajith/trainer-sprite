"use client";

import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { isStill } from "./reshape";
import styles from "./swap.module.css";

/** How long the two take to change places, in milliseconds. */
export const SWAP = 380;

/** Two sets of controls, one in place of the other: the first goes out to the left as the next comes in from the right, and the way back is the same the other way. A `steady` one is always as tall as the taller of the two, so nothing around it moves. */
export function Swap({ second, first, next, steady }: { /** The next one is there. */ second: boolean; first: ReactNode; next: ReactNode; steady?: boolean }) {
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
    if (!steady && before !== now) place.current!.animate({ height: [`${before}px`, `${now}px`] }, { duration: SWAP, easing: "ease-in-out" });
    const timer = setTimeout(() => setMoves(false), SWAP);
    return () => clearTimeout(timer);
  }, [second, moves, steady]);
  return (
    <div ref={place} className={styles.swap} data-moves={moves || undefined} data-second={second} data-steady={steady} style={{ "--swap": `${SWAP}ms` } as CSSProperties}>
      {!second || moves || steady ? <div inert={second}>{first}</div> : null}
      {second || moves || steady ? <div inert={!second}>{next}</div> : null}
    </div>
  );
}
