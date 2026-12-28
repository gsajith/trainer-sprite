"use client";

import { type CSSProperties, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { sized } from "@/lib/sprite-size";
import { Art } from "../lineup/art";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import { OutOfCoins, PackKeys } from "./buy";
import { useFlip } from "./flip";
import { EVERY, FOLD, fold } from "./fold";
import { Cabinet, type Sign } from "./machine";
import styles from "./machine.module.css";
import { isMaking, isOpen, type Stage } from "./move";
import { isStill, reshape } from "./reshape";
import { Slot } from "./slot";

type Example = { name: string; width: number; height: number; low?: boolean };

/** The examples, by their folders in `public/examples`, where SOURCES.md says whose photos they are. The first three show, on a phone two. The row steps to the right from there: the last one in view leaves, and the last of this list comes in. The size is the sprite's, for the styles, because the page doesn't read the file. A `low` figure crouches, so its sprite is drawn smaller than the standing ones. The step from there to the next whole size was too large, so its file has a fifth more pixels each way. */
export const EXAMPLES: Example[] = [
  { name: "jersey", width: 80, height: 80 },
  { name: "coat", width: 80, height: 80 },
  { name: "crouch", width: 96, height: 96, low: true },
  { name: "bob", width: 80, height: 80 },
  { name: "sweater", width: 80, height: 80 },
  { name: "hat", width: 80, height: 80 },
  { name: "beige", width: 80, height: 80 },
];

type Props = {
  sign?: Sign;
  stage?: Stage;
  /** The chosen photo's address in the browser. */
  photo?: string;
  /** The one before, which leaves its place after "New photo". */
  old?: string;
  /** How many sprites this visitor can still make. Unknown when the database didn't answer. */
  left?: number;
  /** One of them goes into the slot. */
  spending: boolean;
  /** The pack keys are out, and the chest stands where the examples were. */
  buying: boolean;
  /** Takes them out and puts them away. Without it nothing is for sale. */
  onBuying?: (buying: boolean) => void;
  onPack: (credits: number) => void;
  /** The pack whose checkout is opening. */
  opening?: number;
  /** The photo is looked at or drawn, so it can't be changed. */
  busy: boolean;
  /** What went wrong, or with `warns` what may. */
  problem?: { title: string; text?: string; warns?: boolean };
  /** What the main key does. Without it the key is off. */
  main?: { label: string; press?: () => void; costs?: boolean };
  /** A second key, for a way out. */
  other?: { label: string; press: () => void };
  mainKey?: RefObject<HTMLButtonElement | null>;
  onPick: () => void;
  children?: ReactNode;
};

/** The machine before the sprite: it takes a photo and a coin, and grows while the sprite is drawn. */
export function Input({ sign, stage, photo, old, left, spending, buying, onBuying, onPack, opening, busy, problem, main, other, mainKey, onPick, children }: Props) {
  const { look } = useLook();
  const { grow, back } = look;
  const screen = useRef<HTMLDivElement>(null);
  const open = isOpen(stage);
  const making = isMaking(stage);
  const backKey = useRef<HTMLButtonElement>(null);
  const slotKey = useRef<HTMLButtonElement>(null);
  const fromSlot = useRef(false);
  useFlip(screen, buying);

  useLayoutEffect(() => reshape(screen.current!, open, open ? grow : (grow * back) / 100), [open, grow, back]);

  // The pressed key is gone, and the keyboard's place with it.
  const was = useRef(buying);
  useEffect(() => {
    if (was.current === buying) return;
    was.current = buying;
    (buying ? backKey : fromSlot.current ? slotKey : mainKey)?.current?.focus({ preventScroll: true });
    if (!buying) fromSlot.current = false;
  }, [buying, mainKey]);

  return (
    <Cabinet
      sign={sign}
      stage={stage}
      buying={buying}
      screen={
        <div ref={screen} data-screen className={`${styles.screen} ${styles.row}`} data-buying={buying}>
          <PhotoFrame photo={photo} old={old} leaves={!stage} busy={busy || buying} away={buying && !photo} onPick={onPick} />
          <Examples holds={busy || buying || !!stage} />
          {buying ? <OutOfCoins wide={!photo} back={backKey} onBack={() => onBuying?.(false)} /> : null}
          {stage === "waiting" ? (
            <div className={styles.wait}>
              <span>
                Takes <span className={styles.whole}>20-30</span> seconds...
              </span>
              <span className={styles.squares} />
            </div>
          ) : null}
        </div>
      }
      keys={
        <>
          <div className={problem?.warns ? `${styles.problem} ${styles.warns}` : styles.problem} role="alert" hidden={!problem}>
            {problem?.warns ? <Art name="alert" /> : null}
            {problem ? (
              <div>
                <b>{problem.title}</b>
                {problem.text}
              </div>
            ) : null}
          </div>
          {buying ? (
            <PackKeys opening={opening} onPack={onPack} />
          ) : (
            <div className={styles.keys}>
              <button ref={mainKey} type="button" className={styles.key} aria-disabled={making || !main?.press} onClick={making ? undefined : main?.press}>
                {making ? "Making..." : (main?.label ?? "Make my sprite")}
                {main?.costs && !making ? <small>Costs 1 coin</small> : null}
              </button>
              {other ? (
                <button type="button" className={`${styles.key} ${styles.other}`} onClick={other.press}>
                  {other.label}
                </button>
              ) : null}
              <Slot
                left={left}
                spending={spending}
                onEmpty={
                  onBuying &&
                  (() => {
                    fromSlot.current = true;
                    onBuying(true);
                  })
                }
                emptyKey={slotKey}
                look={look}
              />
            </div>
          )}
        </>
      }
    >
      {children}
    </Cabinet>
  );
}

/** A blank spot at the start of the row, for the visitor's photo. */
function PhotoFrame({ photo, old, leaves, busy, away, onPick }: { photo?: string; old?: string; leaves: boolean; busy: boolean; /** Flipped away. */ away: boolean; onPick: () => void }) {
  if (!photo)
    return (
      <button type="button" className={styles.frame} data-part data-flips inert={away} onClick={onPick}>
        <span className={styles.plus} aria-hidden="true">
          +
        </span>
        Yours
        {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file */}
        {old ? <img src={old} alt="" className={styles.photo} decoding="sync" data-photo data-old data-leaves={leaves} /> : null}
      </button>
    );
  return (
    <div className={styles.frame} data-part>
      {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file */}
      <img key={photo} src={photo} alt="Your photo" className={styles.photo} data-photo />
      {busy ? null : (
        <button type="button" className={styles.change} onClick={onPick}>
          Change<span className={styles.unseen}> photo</span>
        </button>
      )}
    </div>
  );
}

const SHOWN = 3;

/** Three photos, or two on a phone, each with the sprite made from it, for the eye only. On its back each is a blank tile. Every few seconds the row steps to the right, unless it `holds` or isn't on screen. */
function Examples({ holds }: { holds: boolean }) {
  const { look, colors } = useLook();
  const row = useRef<HTMLDivElement>(null);
  const moves = useRef<Animation[]>([]);
  const [{ first, folds }, setRow] = useState({ first: 0, folds: false });

  useEffect(() => {
    if (holds) return void moves.current.forEach((move) => move.updatePlaybackRate(3)); // a step on its way ends before the tiles flip
    const timer = setInterval(() => {
      const shows = row.current!.querySelector<HTMLElement>("[data-part]")!.offsetWidth > 0; // the row itself has no box to measure
      if (isStill() || !shows || !row.current!.querySelector<HTMLImageElement>("[data-waits] img")?.complete) return;
      setRow((now) => ({ first: (now.first || EXAMPLES.length) - 1, folds: true }));
    }, EVERY);
    return () => clearInterval(timer);
  }, [holds]);

  // The tiles already stand where the step ends, and the one that left is still there.
  useLayoutEffect(() => {
    if (!folds) return;
    const tiles = [...row.current!.children].filter((tile): tile is HTMLElement => tile instanceof HTMLElement && tile.offsetWidth > 0);
    const { arrives, stays, leaves } = fold(tiles[0].offsetWidth, parseFloat(getComputedStyle(row.current!).columnGap));
    moves.current = tiles.map((tile, i) => tile.animate(i === 0 ? arrives : i === tiles.length - 1 ? leaves : stays, { duration: FOLD, fill: "forwards" })); // held at its end until the tile that left is gone
    moves.current[0].onfinish = () => setRow((now) => ({ ...now, folds: false }));
    return () => moves.current.forEach((move) => move.cancel());
  }, [folds]);

  // The next one waits unseen, so that its pictures are there in time.
  const tiles = Array.from({ length: SHOWN + 1 }, (_, i) => ({ ...EXAMPLES[(first + i) % EXAMPLES.length], i }));
  const next = { ...EXAMPLES[(first || EXAMPLES.length) - 1], i: -1 };
  return (
    <div ref={row} className={styles.examples} data-folds={folds} aria-hidden="true">
      {(folds ? tiles : [...tiles.slice(0, SHOWN), next]).map(({ name, low, i, ...size }) => (
        <div key={name} className={styles.frame} data-part={i < 0 ? undefined : ""} data-waits={i < 0 ? "" : undefined} data-example>
          <div className={styles.card} data-flips style={{ "--i": Math.max(i, 0) } as CSSProperties}>
            <div className={styles.front}>
              {/* eslint-disable-next-line @next/next/no-img-element -- an example in its final size */}
              <img src={`/examples/${name}/photo.jpg`} alt="" className={styles.photo} />
              <span className={styles.sticker} data-low={low} style={sized(size)}>
                <Edge sprite={`/examples/${name}/sprite.png`} look={look} color={colors.lit} />
                {/* eslint-disable-next-line @next/next/no-img-element -- a sprite is too small to optimize */}
                <img src={`/examples/${name}/sprite.png`} alt="" />
              </span>
            </div>
            <div className={styles.blank} />
          </div>
        </div>
      ))}
    </div>
  );
}
