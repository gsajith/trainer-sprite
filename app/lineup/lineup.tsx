"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import type { Look } from "@/lib/look";
import type { Pair } from "@/lib/pairs";
import { Edge } from "./edge";
import { Figure } from "./figure";
import styles from "./lineup.module.css";

type Props = {
  look: Look;
  /** The people in the row, the ones nearest the visitor's place first. */
  pairs: Pair[];
  you: { photo?: string; sprite?: string; busy?: boolean };
  /** What sits at the right of the header. */
  account?: ReactNode;
  title: string;
  text?: string;
  /** Whether the title says that something went wrong. */
  problem?: boolean;
  /** Opens the photo picker from the empty frame. The button below does the same for the keyboard. */
  onFrame?: () => void;
  children?: ReactNode;
};

/** The one screen: a row of people, each a photo with its sprite, and a place in the middle for the visitor. */
export function Lineup({ look, pairs, you, account, title, text, problem, onFrame, children }: Props) {
  const place = useRef<HTMLDivElement>(null);
  const people = pairs.slice(0, look.people);
  const left = people.filter((_, i) => i % 2).reverse();
  const right = people.filter((_, i) => i % 2 === 0);
  const done = !!you.sprite;

  useEffect(() => {
    if (look.row === "swipe") place.current?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [look.row, look.people]);

  return (
    <div className={styles.page} style={variables(look)} data-row={look.row} data-side={look.side} data-done={done} data-beside={look.row === "beside" && !you.busy && !done} data-hop={!!you.busy && look.hop} data-headline={look.headline}>
      <header className={styles.header}>
        <span className={styles.name}>SpriteBooth</span>
        {account}
      </header>
      <div className={styles.words} role={problem ? "alert" : undefined} aria-live={problem ? undefined : "polite"} aria-busy={you.busy}>
        <h1>{title}</h1>
        {text ? <p>{text}</p> : null}
      </div>
      <div className={styles.row}>
        <People people={left} from={-left.length} look={look} />
        <div ref={place} className={`${styles.pair} ${styles.you}`} data-alone={!you.photo && (you.busy || done)}>
          {you.photo ? (
            <Photo src={you.photo} alt="Your photo" />
          ) : (
            <div className={`${styles.photo} ${styles.frame}`} onClick={onFrame} data-opens={!!onFrame} />
          )}
          <span className={styles.sprite}>
            <Figure sprite={you.sprite} busy={you.busy} photo={you.photo} look={look} />
          </span>
        </div>
        <People people={right} from={1} look={look} />
      </div>
      <div className={styles.floor}>{children}</div>
    </div>
  );
}

function Photo({ src, alt }: { src: string; alt: string }) {
  return (
    <span className={styles.photo}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file, or an example in its final size */}
      <img src={src} alt={alt} />
    </span>
  );
}

/** Examples, for the eye only: the title and the button say what the page does. */
function People({ people, from, look }: { people: Pair[]; from: number; look: Look }) {
  return (
    <div className={styles.people} data-left={from < 0} aria-hidden="true">
      {people.map(({ photo, sprite }, i) => (
        <div key={photo} className={styles.pair} style={{ "--turn": from + i } as CSSProperties}>
          <Photo src={photo} alt="" />
          <span className={styles.sprite}>
            <Edge sprite={sprite} look={look} />
            {/* eslint-disable-next-line @next/next/no-img-element -- 80 pixels, nothing to optimize */}
            <img src={sprite} alt="" />
          </span>
        </div>
      ))}
    </div>
  );
}

function variables({ colors: { light, dark }, ...look }: Look): CSSProperties {
  const color = (name: keyof typeof light) => `light-dark(${light[name]}, ${dark[name]})`;
  return {
    "--wall": color("wall"),
    "--floor": color("floor"),
    "--ink": color("ink"),
    "--action": color("action"),
    "--action-ink": color("actionInk"),
    "--gap-s": `${look.gap}px`,
    "--gap-w": `${look.gapWide}px`,
    "--photo-s": `${look.photo}px`,
    "--photo-w": `${look.photoWide}px`,
    "--shape": look.shape,
    "--corner": `${look.corner}px`,
    "--mini-s": look.mini,
    "--mini-w": look.miniWide,
    "--yours-s": look.yours,
    "--yours-w": look.yoursWide,
    "--overlap": look.overlap / 100,
    "--drop": `${look.drop}px`,
    "--title-s": `${look.title}px`,
    "--title-w": `${look.titleWide}px`,
    "--hop": `${look.hopTime}ms`,
    "--fade": 1 - look.fade / 100,
    "--move": `${look.move}ms`,
    "--moves": look.moves === "eased" ? "cubic-bezier(0.3, 0, 0.1, 1)" : `steps(${Math.max(2, Math.round(look.move / 90))})`,
    "--reveal": `${look.reveal}ms`,
    "--under": `${look.under}px`,
    "--others": look.others / 100,
    "--others-s": look.othersSprite,
    "--others-w": look.othersSpriteWide,
    "--away-s": `${look.away}px`,
    "--away-w": `${look.awayWide}px`,
  } as CSSProperties;
}
