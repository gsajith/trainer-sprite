"use client";

import type { CSSProperties, ReactNode } from "react";
import type { Look } from "@/lib/look";
import type { Pair } from "@/lib/pairs";
import { buttonText, DAY, NIGHT, type Palette, textColor } from "@/lib/pixel";
import { Edge } from "../edge";
import { Art } from "./art";
import { Card } from "./card";
import styles from "./pixel.module.css";
import { Scene } from "./scene";

type Props = {
  look: Look;
  font: string;
  night: boolean;
  pairs: Pair[];
  sprite?: string;
  title: string;
  onFrame?: () => void;
  children?: ReactNode;
};

/** The lineup as a pixel scene. Two states so far: the row with a place for the visitor, and the finished sprite on its pass. */
export function PixelLineup({ look, font, night, pairs, sprite, title, onFrame, children }: Props) {
  const colors = night ? NIGHT : DAY;
  const people = pairs.slice(0, look.people);
  return (
    <div className={styles.page} style={variables(look, colors, night, font)} data-done={!!sprite}>
      <Scene colors={colors} night={night} size={look.mini} />
      <header className={styles.header}>
        <span className={styles.name}>SpriteBooth</span>
      </header>
      {sprite ? null : (
        <div className={styles.words}>
          <h1>{title}</h1>
        </div>
      )}
      {sprite ? (
        <Card look={look} sprite={sprite} number="No. 0001" made="Dec 27, 2026" colors={colors} night={night} size={look.mini} />
      ) : (
        <div className={styles.row} data-ground>
          <People people={people.filter((_, i) => i % 2).reverse()} look={look} left />
          <div className={styles.pair}>
            <span className={styles.photo}>
              <span className={styles.print} onClick={onFrame} data-opens={!!onFrame}>
                <Art name="camera" colors={colors} />
              </span>
            </span>
            <span className={styles.sprite}>
              <span className={styles.spot}>
                <Art name="down" colors={colors} />
                <Art name="sign" colors={colors} />
              </span>
            </span>
          </div>
          <People people={people.filter((_, i) => i % 2 === 0)} look={look} />
        </div>
      )}
      <div className={`${styles.box} ${styles.panel}`} data-ground={sprite ? true : undefined}>
        {sprite ? <h1>{title}</h1> : null}
        {children}
      </div>
    </div>
  );
}

function People({ people, look, left = false }: { people: Pair[]; look: Look; left?: boolean }) {
  return (
    <div className={styles.people} data-left={left} aria-hidden="true">
      {people.map(({ photo, sprite }) => (
        <div key={photo} className={styles.pair}>
          {/* eslint-disable @next/next/no-img-element -- small files in their final size */}
          <span className={styles.photo}>
            <span className={styles.print}>
              <img src={photo} alt="" />
            </span>
          </span>
          <span className={styles.sprite}>
            <Edge sprite={sprite} look={look} />
            <img src={sprite} alt="" />
          </span>
          {/* eslint-enable @next/next/no-img-element */}
        </div>
      ))}
    </div>
  );
}

function variables(look: Look, c: Palette, night: boolean, font: string): CSSProperties {
  return {
    "--px": `${look.mini}px`,
    "--art": `${look.mini}px`,
    "--pixel-font": font,
    "--text": textColor(night),
    "--button-text": buttonText(night),
    "--line": c.line,
    "--soft": c.soft,
    "--paper": c.paper,
    "--fold": c.fold,
    "--cloud": c.cloud,
    "--sky": c.sky,
    "--leaf": c.leaf,
    "--trim": c.sandDark,
    "--band": c.sky,
    "--shade": c.leafDeep,
    "--coral": c.coral,
    "--coral-dark": c.coralDark,
    "--photo-s": `${look.photo}px`,
    "--photo-w": `${look.photoWide}px`,
    "--gap": `${look.gap}px`,
    "--overlap": look.overlap / 100,
    "--drop": `${look.drop}px`,
    "--title": `${look.title}px`,
    "--title-w": `${look.titleWide}px`,
    "--reveal": `${look.reveal}ms`,
  } as CSSProperties;
}
