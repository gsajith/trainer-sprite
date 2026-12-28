"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Look } from "@/lib/look";
import { inCredits } from "../account";
import { COIN, drawCoin, REST } from "./coin";
import styles from "./machine.module.css";

/** Milliseconds from the press: the coin turns edge-on, slides into the slot, and what comes next takes its place. */
const EDGE_ON = 220;
const SLIDE = { from: 160, time: 380 };
const GULP = 180;
const NEXT = 1290;

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** How far the coin goes to be inside the slot, from wherever it stands. */
const way = (coin: HTMLElement) => coin.offsetLeft + 66;
const smooth = (at: number) => (at < 0.5 ? 2 * at * at : 1 - (2 - 2 * at) ** 2 / 2);

type Props = {
  /** How many sprites this visitor can still make. Unknown when the database didn't answer. */
  left?: number;
  /** One of them is being spent: the coin goes in, and the count goes down as it does. */
  spending: boolean;
  /** Takes the coin's place when none is left. */
  buy: ReactNode;
  look: Look;
};

/** The coin slot, the coin and the count. The only place that shows how many are left. */
export function Slot({ left, spending, buy, look }: Props) {
  const coin = useRef<HTMLCanvasElement>(null);
  const turning = useRef(false);
  // How far the coin is on its way in: at rest, at the slot, inside, and followed by the next one.
  const [step, setStep] = useState<"rest" | "gulp" | "in" | "next">("rest");
  const paid = spending && step !== "rest";
  const count = left === undefined ? undefined : paid ? left - 1 : left;
  const empty = count === 0 && (!paid || step === "next");
  const coinShows = !empty && step !== "in";

  useEffect(() => {
    if (coinShows) drawCoin(coin.current!.getContext("2d")!, REST);
  }, [coinShows]);

  useEffect(() => {
    if (!spending) return;
    const canvas = coin.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const start = performance.now();
    let frame = 0;
    const go = () => {
      if (still()) return setStep("next");
      const time = performance.now() - start;
      const slide = Math.min(Math.max((time - SLIDE.from) / SLIDE.time, 0), 1);
      const inside = SLIDE.from + SLIDE.time;
      if (time < inside) {
        drawCoin(context, REST + (0.25 - REST) * smooth(Math.min(time / EDGE_ON, 1)));
        canvas.style.transform = `translateX(${-way(canvas) * slide ** 3}px) scale(${1 - 0.3 * Math.min(slide * 1.6, 1)})`; // small enough for the slot before it gets there
      }
      setStep(time >= NEXT ? "next" : time >= inside + GULP ? "in" : slide > 0.75 ? "gulp" : "rest");
      if (time >= inside) canvas.style.visibility = "hidden";
      if (time < NEXT) frame = requestAnimationFrame(go);
      else canvas.removeAttribute("style");
    };
    frame = requestAnimationFrame(go);
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeAttribute("style");
      drawCoin(context, REST);
      setStep("rest");
    };
  }, [spending]);

  /** One turn in 16 steps, for fun. */
  function turn() {
    if (turning.current || spending || !coinShows || still()) return;
    turning.current = true;
    const start = performance.now();
    const go = () => {
      const at = Math.min((performance.now() - start) / look.coinTurn, 1);
      const context = coin.current?.getContext("2d");
      if (context && at < 1) {
        drawCoin(context, REST + Math.round((1 - (1 - at) ** 3) * 16) / 16);
        requestAnimationFrame(go);
        return;
      }
      if (context) drawCoin(context, REST);
      turning.current = false;
    };
    go();
  }

  return (
    <div className={styles.slot} data-gulp={spending && step === "gulp"} onClick={turn}>
      <span className={styles.hole} />
      {empty ? (
        <div className={styles.buy}>{buy ?? <Count count={0} />}</div>
      ) : (
        <>
          <span className={styles.arrow} />
          <span className={styles.lane}>
            <canvas key={String(coinShows)} ref={coin} width={COIN} height={COIN} data-next={spending && step === "next"} hidden={!coinShows} aria-hidden="true" />
            {count === undefined ? null : <Count count={count} />}
          </span>
        </>
      )}
    </div>
  );
}

function Count({ count }: { count: number }) {
  return (
    <span className={styles.count} data-digits={String(count).length}>
      <span aria-hidden="true">×{count}</span>
      <span className={styles.unseen}>{inCredits(count)}</span>
    </span>
  );
}
