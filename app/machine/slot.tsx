"use client";

import { type Ref, type RefObject, useEffect, useRef, useState } from "react";
import type { Look } from "@/lib/look";
import { inCredits } from "@/lib/pack";
import { COIN, drawCoin, MISSING, REST } from "./coin";
import styles from "./machine.module.css";
import { isStill } from "./reshape";

/** Milliseconds from the press: the coin turns edge-on, slides into the slot, and what comes next takes its place. */
const EDGE_ON = 180;
const SLIDE = { from: 80, time: 320 };
const GULP = 160;
const NEXT = 1000;
/** Until the keys are back round, so that the coin is seen as it comes out. */
const OUT_AT = 200;

/** How far the coin goes to be inside the slot, from wherever it stands. */
const way = (coin: HTMLElement) => coin.offsetLeft + 66;
const smooth = (at: number) => (at < 0.5 ? 2 * at * at : 1 - (2 - 2 * at) ** 2 / 2);

type Props = {
  /** How many sprites this visitor can still make. Unknown when the database didn't answer. */
  left?: number;
  /** One of them is being spent: the coin goes in. */
  spending: boolean;
  /** It is used up, so the count goes down. */
  taken?: boolean;
  /** Pressing the slot leads to more coins: to the pack keys once none is left, and before that to the dialog with them. */
  onMore?: () => void;
  /** Not right now. */
  off?: boolean;
  moreKey?: Ref<HTMLButtonElement>;
  /** Coins have just been paid for: the count is on its way to this one, and a press leads on. */
  fills?: { to: number; onPress: () => void };
  look: Look;
};

/** The coin slot, the coin and the count. The only place that shows how many are left. */
export function Slot({ left, spending, taken = true, onMore, off, moreKey, fills, look }: Props) {
  const coin = useRef<HTMLCanvasElement>(null);
  // How far the coin is on its way in: at rest, at the slot, inside, and followed by the next one. Or on its way back out.
  const [step, setStep] = useState<"rest" | "gulp" | "in" | "next" | "back">("rest");
  const paid = spending && step !== "rest" && step !== "back";
  const after = left === undefined ? undefined : paid ? left - 1 : left; // once the coin is used up
  const count = taken ? after : left;
  const empty = count === 0 && !spending && !fills;
  const from = useRef("");
  const comesBack = !spending && step === "back";
  const coinShows = (after !== 0 || !!fills) && step !== "in";
  const going = spending && step !== "next"; // the coin on its way in. The one that takes its place rests like any other.

  useEffect(() => {
    if (coinShows) drawCoin(coin.current!.getContext("2d")!, REST);
    // Nothing was spent, so it comes back out.
    if (coinShows && comesBack && !isStill()) coin.current!.animate({ transform: [from.current || `translateX(${-way(coin.current!)}px) scale(0.7)`, "none"] }, { duration: 400, delay: from.current ? 0 : OUT_AT, easing: "ease-out", fill: "backwards" });
  }, [coinShows, comesBack]);

  useEffect(() => {
    if (!spending) return;
    const canvas = coin.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const start = performance.now();
    let frame = 0;
    const go = () => {
      if (isStill()) return setStep("next");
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
      from.current = canvas.style.visibility ? "" : canvas.style.transform; // turned down before it was in
      canvas.removeAttribute("style");
      drawCoin(context, REST);
      setStep("back");
    };
  }, [spending]);

  const turn = useResting(coin, coinShows && !going, look);

  const inside = (
    <>
      <span className={styles.hole} />
      <span className={styles.arrow} />
      <span className={styles.lane}>
        {/* Under the coin from the moment it is put in, so the coin uncovers it as it goes: the next coin, small, or the ring when this was the last one. Neither is there while a coin rests, or a turning coin would show it. */}
        {spending && left !== undefined && left > 1 && step !== "next" ? <Spare /> : null}
        {empty || (count === 0 && spending) || (spending && left === 1) ? (
        <svg viewBox={`0 0 ${COIN} ${COIN}`} shapeRendering="crispEdges" fill="currentColor" className={styles.missing} aria-hidden="true">
          <path d={MISSING.face} fillOpacity="0.3" />
          <path d={MISSING.lines} />
        </svg>
        ) : null}
        <canvas key={String(coinShows)} ref={coin} width={COIN} height={COIN} data-next={spending && step === "next"} hidden={!coinShows} aria-hidden="true" onMouseEnter={turn} />
        {count === undefined ? null : <Count count={count} widest={fills?.to} />}
      </span>
    </>
  );
  if (fills)
    return (
      <button type="button" className={styles.slot} onClick={fills.onPress}>
        {inside}
      </button>
    );
  // Not while the count is unknown, because nobody can pay then.
  if (onMore && left !== undefined)
    return (
      <button ref={moreKey} type="button" className={styles.slot} aria-disabled={off || undefined} aria-haspopup={left ? "dialog" : undefined} data-gulp={(spending && step === "gulp") || undefined} onClick={off ? undefined : onMore}>
        {inside}
        {off ? null : <span className={styles.unseen}>. Need coins?</span>}
      </button>
    );
  return (
    <div className={styles.slot} data-gulp={spending && step === "gulp"} onClick={turn}>
      {inside}
    </div>
  );
}

/** Moves a coin that rests: it sways, and every 6 seconds it turns once. Returns that turn, for a mouse or a press. */
export function useResting(coin: RefObject<HTMLCanvasElement | null>, rests: boolean, look: Look): () => void {
  const turning = useRef(false);

  /** One turn in 16 steps, for fun. */
  function turn() {
    if (turning.current || !rests || isStill()) return;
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

  // It turns a little to each side and back, a tenth of a turn in all. A whole turn is for the mouse.
  useEffect(() => {
    if (!rests || isStill()) return;
    let frame = 0;
    let drawn = 0;
    const go = () => {
      frame = requestAnimationFrame(go);
      if (turning.current) return;
      const at = sway();
      const context = coin.current?.getContext("2d");
      if (!context || at === drawn) return;
      drawn = at;
      drawCoin(context, REST + at);
    };
    frame = requestAnimationFrame(go);
    return () => cancelAnimationFrame(frame);
  }, [coin, rests]);

  const turnNow = useRef(turn);
  useEffect(() => {
    turnNow.current = turn;
  });
  useEffect(() => {
    const timer = setInterval(() => turnNow.current(), 6000);
    return () => clearInterval(timer);
  }, []);
  return turn;
}

/** The count, whose digits roll like a counter's: down as it gets lower, and up as a coin comes back. */
function Count({ count, widest = count }: { count: number; /** Another count that the digits have to be small enough for. */ widest?: number }) {
  const [shown, setShown] = useState({ count, was: count });
  if (count !== shown.count) setShown({ count, was: shown.count });
  const { was } = shown;
  const places = Math.max(String(count).length, String(was).length);
  const [now, old] = [count, was].map((one) => String(one).padStart(places));
  return (
    <span className={styles.count} data-digits={String(Math.max(count, widest)).length}>
      <span aria-hidden="true">
        ×
        {[...now].map((digit, i) => (
          <span key={`${places - i} ${old[i]}${digit}`} className={styles.digit} data-was={old[i] === digit ? undefined : old[i].trim()} data-up={count > was || undefined}>
            {digit.trim()}
          </span>
        ))}
      </span>
      <span className={styles.unseen}>{inCredits(count)}</span>
    </span>
  );
}

/** How far a resting coin is turned right now: a little to each side and back, a tenth of a turn in all. It goes by the clock, so the waiting coin and the one that takes its place turn as one. */
const sway = () => Math.round(Math.sin((performance.now() / 2600) * 2 * Math.PI) * 0.05 * 64) / 64;

/** The next coin, waiting small behind the one that goes in. It grows as that one leaves, and keeps turning. */
function Spare() {
  const coin = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = coin.current!.getContext("2d")!;
    drawCoin(context, REST);
    if (isStill()) return;
    let frame = 0;
    const go = () => {
      frame = requestAnimationFrame(go);
      drawCoin(context, REST + sway());
    };
    frame = requestAnimationFrame(go);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={coin} width={COIN} height={COIN} className={styles.spare} aria-hidden="true" />;
}
