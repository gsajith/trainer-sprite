"use client";

import Link from "next/link";
import { createContext, type CSSProperties, type DragEvent, type ReactNode, useContext, useSyncExternalStore } from "react";
import { LOOK, type Look } from "@/lib/look";
import type { Pair } from "@/lib/pairs";
import { both, PALETTES } from "@/lib/palette";
import { type Size, sized, spriteSize } from "@/lib/sprite-size";
import { Art } from "./art";
import { Edge } from "./edge";
import styles from "./lineup.module.css";
import { Scene } from "./scene";

/** What /screens changes while it tunes the look. */
export const Tuning = createContext<{ look: Look; night?: boolean; style?: CSSProperties }>({ look: LOOK });

type Props = {
  /** The people in the row, the ones nearest the visitor's place first. */
  pairs?: Pair[];
  /** Whether the visitor has a place among them, still empty. */
  you?: boolean;
  title: string;
  text?: ReactNode;
  children?: ReactNode;
};

/** How large a sprite the visitor's place has room for. */
const PLACE: Size = { width: 80, height: 80 };

const DARK = "(prefers-color-scheme: dark)";
const onChange = (change: () => void) => {
  const query = matchMedia(DARK);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
export const useNight = () => useSyncExternalStore(onChange, () => matchMedia(DARK).matches, () => false);

/** The look now, tuned or not, and by day or night. `night` is only set where /screens chose it. */
export function useLook() {
  const { look, night, style } = useContext(Tuning);
  const system = useNight();
  const colors = PALETTES[(night ?? system) ? "night" : "day"];
  return { look, night, colors, edge: colors === PALETTES.night ? colors.text : colors.cloud, style: { ...variables(look), ...style } };
}

/** Takes a file dropped anywhere on the page. */
export const dropsOn = (onDrop?: (file: File | undefined) => void) =>
  onDrop && {
    onDragOver: (event: DragEvent) => event.preventDefault(),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      onDrop(event.dataTransfer.files[0]);
    },
  };

/** The pages without the machine: the home page of a site that isn't open yet, the counts and the access code. A row of people, each a photo with its sprite, a place in the middle for the visitor, and a box for words and buttons. */
export function Lineup({ pairs = [], you, title, text, children }: Props) {
  const { look, night, edge, style } = useLook();
  const people = pairs.slice(0, look.people);
  const left = people.filter((_, i) => i % 2).reverse();
  const right = people.filter((_, i) => i % 2 === 0);

  return (
    <>
      <Scene night={night} />
      <main className={styles.page} style={{ ...style, ...sized(PLACE) }} data-empty={!you && !people.length} data-beside={!!people.length}>
        <header className={styles.header}>
          <Link href="/" className={styles.name}>
            SpriteBooth
          </Link>
        </header>
        <div className={styles.words} aria-live="polite">
          <h1>{title}</h1>
        </div>
        <div className={styles.row}>
          <People people={left} left look={look} edge={edge} />
          {you ? (
            <div className={`${styles.pair} ${styles.you}`}>
              <div className={styles.photo}>
                <span className={styles.print}>
                  <Art name="camera" />
                </span>
              </div>
              <span className={styles.sprite}>
                <span className={styles.spot} aria-hidden="true">
                  <Art name="down" />
                  <Art name="sign" />
                </span>
              </span>
            </div>
          ) : null}
          <People people={right} look={look} edge={edge} />
        </div>
        <div className={styles.floor}>
          <div className={styles.text} aria-live="polite">
            {text}
          </div>
          {children}
        </div>
      </main>
    </>
  );
}

function Photo({ src }: { src: string }) {
  return (
    <span className={styles.photo}>
      <span className={styles.print}>
        {/* eslint-disable-next-line @next/next/no-img-element -- an example in its final size */}
        <img src={src} alt="" />
      </span>
    </span>
  );
}

/** Examples, for the eye only: the title and the button say what the page does. */
function People({ people, left, look, edge }: { people: Pair[]; left?: boolean; look: Look; edge: string }) {
  return (
    <div className={styles.people} data-left={!!left} aria-hidden="true">
      {people.map(({ photo, sprite, scale }) => (
        <div key={photo} className={styles.pair} style={{ "--scale": scale, ...sized(spriteSize(sprite)) } as CSSProperties}>
          <Photo src={photo} />
          <span className={styles.sprite}>
            <Edge sprite={sprite} look={look} color={edge} />
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
            <img src={sprite} alt="" />
          </span>
        </div>
      ))}
    </div>
  );
}

const variables = (look: Look) =>
  ({
    "--gap-s": `${look.gap}px`,
    "--gap-w": `${look.gapWide}px`,
    "--photo-s": `${look.photo}px`,
    "--photo-w": `${look.photoWide}px`,
    "--mini-s": look.mini,
    "--mini-w": look.miniWide,
    "--overlap": look.overlap / 100,
    "--drop": `${look.drop}px`,
    "--title-s": `${look.title}px`,
    "--title-w": `${look.titleWide}px`,
    "--ink": both("text"),
    "--line": both("line"),
    "--field": `light-dark(${PALETTES.day.line}, ${PALETTES.night.soft})`, // of a field, which has to stand out from the box
    "--paper": both("paper"),
    "--fold": both("fold"),
    "--shade": both("leafDeep"),
    "--cast": "light-dark(rgb(0 0 0 / 0.4), rgb(0 0 0 / 0.65))",
    "--coral": both("coral"),
    "--coral-dark": both("coralDark"),
    "--on-coral": both("onCoral"),
    "--coin": both("coin"),
    "--coin-dark": both("coinDark"),
    "--on-coin": both("onCoin"),
  }) as CSSProperties;
