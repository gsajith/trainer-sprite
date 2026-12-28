"use client";

import type { ReactNode, RefObject } from "react";
import { PACK } from "@/lib/pack";
import { type Account, BuyPack, SignInLink } from "../account";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import { Machine, type Sign } from "./machine";
import styles from "./machine.module.css";
import { Slot } from "./slot";

/** The examples on the screen, by their folders in `public/examples`, where SOURCES.md says whose photos they are. */
export const EXAMPLES = ["jersey", "coat", "bob"];

type Props = {
  account?: Account;
  sign?: Sign;
  /** The chosen photo's address in the browser. */
  photo?: string;
  /** How many sprites this visitor can still make. Unknown when the database didn't answer. */
  left?: number;
  /** The main key was pressed, and one of them goes into the slot. */
  spending: boolean;
  /** Whether credits can be bought. */
  forSale: boolean;
  news?: string;
  mainKey?: RefObject<HTMLButtonElement | null>;
  onPick: () => void;
  onMake: () => void;
  onDrop: (file: File | undefined) => void;
  children?: ReactNode;
};

/** The machine before a drawing: it takes a photo and a coin. */
export function Input({ account, sign, photo, left, spending, forSale, news, mainKey, onPick, onMake, onDrop, children }: Props) {
  const { look } = useLook();
  const price = (
    <span>
      {PACK.credits} <span className={styles.unseen}>credits </span>for {PACK.price}
    </span>
  );
  const buy = !forSale ? null : typeof account === "object" ? <BuyPack credits={account.credits} label={price} className={styles.buyKey} /> : <SignInLink label={price} className={styles.buyKey} />;

  return (
    <Machine
      account={account}
      sign={sign}
      news={news}
      onDrop={onDrop}
      screen={
        <div className={`${styles.screen} ${styles.row}`}>
          <PhotoFrame photo={photo} busy={spending} onPick={onPick} />
          <Examples />
        </div>
      }
      keys={
        <div className={styles.keys}>
          <button ref={mainKey} type="button" className={styles.key} aria-disabled={spending} onClick={spending ? undefined : photo ? onMake : onPick}>
            {spending ? "Making..." : photo ? "Make my sprite" : "Choose a photo"}
            {photo && left && !spending ? <small>Costs 1 coin</small> : null}
          </button>
          <Slot left={left} spending={spending} buy={buy} look={look} />
        </div>
      }
    >
      {children}
    </Machine>
  );
}

/** A blank spot at the start of the row, for the visitor's photo. */
function PhotoFrame({ photo, busy, onPick }: { photo?: string; busy: boolean; onPick: () => void }) {
  if (!photo)
    return (
      <button type="button" className={styles.frame} onClick={onPick}>
        <span className={styles.plus} aria-hidden="true">
          +
        </span>
        Yours
      </button>
    );
  return (
    <div className={styles.frame}>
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

/** Three photos, each with the sprite made from it, for the eye only. */
function Examples() {
  const { look, colors } = useLook();
  return EXAMPLES.map((name) => (
    <div key={name} className={styles.frame} data-example aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- an example in its final size */}
      <img src={`/examples/${name}/photo.jpg`} alt="" className={styles.photo} />
      <span className={styles.sticker}>
        <Edge sprite={`/examples/${name}/sprite.png`} look={look} color={colors.lit} />
        {/* eslint-disable-next-line @next/next/no-img-element -- 80 pixels, nothing to optimize */}
        <img src={`/examples/${name}/sprite.png`} alt="" />
      </span>
    </div>
  ));
}
