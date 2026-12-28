"use client";

import { type CSSProperties, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { PACK } from "@/lib/pack";
import { sized } from "@/lib/sprite-size";
import { type Account, BuyPack, SignInLink } from "../account";
import { Art } from "../lineup/art";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import { Cabinet, type Sign } from "./machine";
import styles from "./machine.module.css";
import { isMaking, isOpen, type Stage } from "./move";
import { reshape } from "./reshape";
import { Slot } from "./slot";

/** The examples on the screen, by their folders in `public/examples`, where SOURCES.md says whose photos they are. The size is the sprite's, for the styles, because the page doesn't read the file. */
export const EXAMPLES = [
  { name: "jersey", width: 80, height: 80 },
  { name: "coat", width: 80, height: 80 },
  { name: "bob", width: 80, height: 80 },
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
        <div ref={screen} data-screen className={`${styles.screen} ${styles.row}`}>
          <PhotoFrame photo={photo} old={old} leaves={!stage} busy={busy} onPick={onPick} />
          <Examples />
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
      <img key={photo} src={photo} alt="Your photo" className={styles.photo} data-photo />
      {busy ? null : (
        <button type="button" className={styles.change} onClick={onPick}>
          Change<span className={styles.unseen}> photo</span>
        </button>
      )}
    </div>
  );
}

/** Three photos, each with the sprite made from it, for the eye only. On its back each is a blank tile. */
function Examples() {
  const { look, colors } = useLook();
  return EXAMPLES.map(({ name, ...size }, i) => (
    <div key={name} className={styles.frame} data-part data-example aria-hidden="true">
      <div className={styles.card} style={{ "--i": i } as CSSProperties}>
        <div className={styles.front}>
          {/* eslint-disable-next-line @next/next/no-img-element -- an example in its final size */}
          <img src={`/examples/${name}/photo.jpg`} alt="" className={styles.photo} />
          <span className={styles.sticker} style={sized(size)}>
            <Edge sprite={`/examples/${name}/sprite.png`} look={look} color={colors.lit} />
            {/* eslint-disable-next-line @next/next/no-img-element -- a sprite is too small to optimize */}
            <img src={`/examples/${name}/sprite.png`} alt="" />
          </span>
        </div>
        <div className={styles.blank} />
      </div>
    </div>
  ));
}
