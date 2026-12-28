"use client";

import { type CSSProperties, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PACK } from "@/lib/pack";
import { sized } from "@/lib/sprite-size";
import { type Account, BuyPack, SignInLink } from "../account";
import { Art } from "../lineup/art";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import { EVERY, FOLD, fold } from "./fold";
import { Cabinet, type Sign } from "./machine";
import styles from "./machine.module.css";
import { isMaking, isOpen, type Stage } from "./move";
import { isStill, reshape } from "./reshape";
import { Slot } from "./slot";

type Example = { name: string; width: number; height: number; low?: boolean };

/** The examples, by their folders in `public/examples`, where SOURCES.md says whose photos they are. The first three show, and the row steps to the right from there: the third leaves first, and the last one comes in. The size is the sprite's, for the styles, because the page doesn't read the file. A `low` figure crouches, so its sprite is drawn smaller than the standing ones. */
export const EXAMPLES: Example[] = [
  { name: "jersey", width: 80, height: 80 },
  { name: "coat", width: 80, height: 80 },
  { name: "crouch", width: 80, height: 80, low: true },
  { name: "bob", width: 80, height: 80 },
  { name: "sweater", width: 80, height: 80 },
  { name: "hat", width: 80, height: 80 },
  { name: "beige", width: 80, height: 80 },
];

type Props = {
  account?: Account;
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
  /** Whether credits can be bought. */
  forSale: boolean;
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
export function Input({ account, sign, stage, photo, old, left, spending, forSale, busy, problem, main, other, mainKey, onPick, children }: Props) {
  const { look } = useLook();
  const { grow, back } = look;
  const screen = useRef<HTMLDivElement>(null);
  const open = isOpen(stage);
  const [two, setTwo] = useState(false); // TRIAL #190: ?row=2 shows the second phone layout
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only there after the first render
  useEffect(() => setTwo(new URLSearchParams(location.search).get("row") === "2"), []);
  const making = isMaking(stage);
  const price = (
    <span>
      {PACK.credits} <span className={styles.unseen}>coins </span>for {PACK.price}
    </span>
  );
  const buy = !forSale ? null : typeof account === "object" ? <BuyPack credits={account.credits} label={price} className={styles.buyKey} /> : <SignInLink buying label={price} className={styles.buyKey} />;

  useLayoutEffect(() => reshape(screen.current!, open, open ? grow : (grow * back) / 100), [open, grow, back]);

  return (
    <Cabinet
      sign={sign}
      stage={stage}
      screen={
        <div ref={screen} data-screen data-two={two} className={`${styles.screen} ${styles.row}`}>
          <PhotoFrame photo={photo} old={old} leaves={!stage} busy={busy} onPick={onPick} />
          <Examples holds={busy || !!stage} />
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
            <Slot left={left} spending={spending} buy={buy} look={look} />
          </div>
        </>
      }
    >
      {children}
    </Cabinet>
  );
}

/** A blank spot at the start of the row, for the visitor's photo. */
function PhotoFrame({ photo, old, leaves, busy, onPick }: { photo?: string; old?: string; leaves: boolean; busy: boolean; onPick: () => void }) {
  if (!photo)
    return (
      <button type="button" className={styles.frame} data-part onClick={onPick}>
        <span className={styles.plus} aria-hidden="true">
          +
        </span>
        Yours
        {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file */}
        {old ? <img src={old} alt="" className={styles.photo} decoding="sync" data-old data-leaves={leaves} /> : null}
      </button>
    );
  return (
    <div className={styles.frame} data-part>
      {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file */}
      <img key={photo} src={photo} alt="Your photo" className={styles.photo} />
      {busy ? null : (
        <button type="button" className={styles.change} onClick={onPick}>
          Change<span className={styles.unseen}> photo</span>
        </button>
      )}
    </div>
  );
}

const SHOWN = 3;

/** Three photos, each with the sprite made from it, for the eye only. On its back each is a blank tile. Every few seconds the row steps to the right, unless it `holds`. */
function Examples({ holds }: { holds: boolean }) {
  const { look, colors } = useLook();
  const row = useRef<HTMLDivElement>(null);
  const moves = useRef<Animation[]>([]);
  const [{ first, folds }, setRow] = useState({ first: 0, folds: false });

  useEffect(() => {
    if (holds) return void moves.current.forEach((move) => move.updatePlaybackRate(3)); // a step on its way ends before the tiles flip
    const timer = setInterval(() => {
      if (isStill() || !row.current!.querySelector<HTMLImageElement>("[data-waits] img")?.complete) return;
      setRow((now) => ({ first: (now.first || EXAMPLES.length) - 1, folds: true }));
    }, EVERY);
    return () => clearInterval(timer);
  }, [holds]);

  // The tiles already stand where the step ends, and the one that left is still there.
  useLayoutEffect(() => {
    if (!folds) return;
    const tiles = [...row.current!.children].filter((tile): tile is HTMLElement => tile instanceof HTMLElement && tile.offsetWidth > 0);
    const { arrives, stays, leaves } = fold(tiles[0].offsetWidth, parseFloat(getComputedStyle(row.current!).columnGap));
    moves.current = tiles.map((tile, i) => tile.animate(i === 0 ? arrives : i === tiles.length - 1 ? leaves : stays, FOLD));
    moves.current[0].onfinish = () => {
      moves.current = [];
      setRow((now) => ({ ...now, folds: false }));
    };
    return () => moves.current.forEach((move) => move.cancel());
  }, [folds]);

  // The next one waits unseen, so that its pictures are there in time.
  const tiles = Array.from({ length: SHOWN + 1 }, (_, i) => ({ ...EXAMPLES[(first + i) % EXAMPLES.length], i }));
  const next = { ...EXAMPLES[(first || EXAMPLES.length) - 1], i: -1 };
  return (
    <div ref={row} className={styles.examples} data-folds={folds} aria-hidden="true">
      {(folds ? tiles : [...tiles.slice(0, SHOWN), next]).map(({ name, low, i, ...size }) => (
        <div key={name} className={styles.frame} data-part={i < 0 ? undefined : ""} data-waits={i < 0 ? "" : undefined} data-example>
          <div className={styles.card} style={{ "--i": Math.max(i, 0) } as CSSProperties}>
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
