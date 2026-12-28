"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { both, type Palette } from "@/lib/palette";
import { type Account, AccountMenu } from "../account";
import { dropsOn, useLook } from "../lineup/lineup";
import page from "../lineup/lineup.module.css";
import { Scene } from "../lineup/scene";
import styles from "./machine.module.css";

/** What the sign says for each kind of sprite. Only the trainer exists, so the sign doesn't switch yet. */
export const SIGNS = { trainer: "Trainer sprite", overworld: "Overworld sprite" };

export type Sign = keyof typeof SIGNS;

type Props = {
  account?: Account;
  sign?: Sign;
  /** For a screen reader, when something happened that only the eye can see. */
  news?: string;
  onDrop: (file: File | undefined) => void;
  /** What is on its screen, */
  screen: ReactNode;
  /** the keys under that, */
  keys: ReactNode;
  /** and what stands below the machine, on the grass. */
  children?: ReactNode;
};

/** The home page's machine: its body, its sign, and the field it stands in. */
export function Machine({ account, sign = "trainer", news, onDrop, screen, keys, children }: Props) {
  const { look, night, colors, style } = useLook();
  return (
    <main className={`${page.page} ${styles.page}`} style={{ ...COLORS, ...style }} {...dropsOn(onDrop)}>
      <Scene colors={colors} night={night} size={look.mini} look={look} state="" feet="calc(50% + 82px)" />
      <header className={`${page.header} ${styles.header}`}>{account ? <AccountMenu account={account} counted /> : null}</header>
      <div className={styles.stage}>
        <h1 className={styles.logo}>
          <Link href="/">spritebooth</Link>
        </h1>
        <div className={styles.machine}>
          <div className={styles.sign}>
            <span>{SIGNS[sign]}</span>
          </div>
          {screen}
          {keys}
        </div>
        {children ? <div className={styles.below}>{children}</div> : null}
      </div>
      <div className={styles.unseen} aria-live="polite">
        {news}
      </div>
    </main>
  );
}

const NAMES = ["rim", "ink", "lit", "body", "pill", "screen", "frame", "slot", "slotRing", "sign", "signText", "signGlow", "buy", "off", "onOff", "coral", "leaf"] satisfies (keyof Palette)[];
const COLORS = Object.fromEntries(NAMES.map((name) => [`--m-${name}`, both(name)]));
