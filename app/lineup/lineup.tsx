"use client";

import Link from "next/link";
import { createContext, type CSSProperties, type DragEvent, type ReactNode, type RefObject, useContext, useSyncExternalStore } from "react";
import { LOOK, type Look } from "@/lib/look";
import type { Pair } from "@/lib/pairs";
import { both, PALETTES } from "@/lib/palette";
import { isGroup, sized, spriteSize } from "@/lib/sprite-size";
import { type Account, AccountMenu } from "../account";
import { Art } from "./art";
import { Edge } from "./edge";
import { Figure, PLACEHOLDER } from "./figure";
import styles from "./lineup.module.css";
import { Scene } from "./scene";

/** What /screens changes while it tunes the look. */
export const Tuning = createContext<{ look: Look; night?: boolean; style?: CSSProperties }>({ look: LOOK });

type Props = {
  /** The people in the row, the ones nearest the visitor's place first. */
  pairs?: Pair[];
  /** The visitor's place. A page that isn't about their photo has none. */
  you?: { photo?: string; sprite?: string; busy?: boolean };
  account?: Account;
  title: string;
  text?: ReactNode;
  /** Takes the focus when the button that had it goes away. */
  words?: RefObject<HTMLDivElement | null>;
  /** Opens the photo picker from the empty frame. The button below does the same for the keyboard. */
  onFrame?: () => void;
  onDrop?: (file: File | undefined) => void;
  /** How tall the box can get, for a page where all of it has to show at once. The sky makes room, and the title has one line. */
  box?: `${number}rem`;
  children?: ReactNode;
};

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

/** Every screen of the site but the machine's, which are the home page and a sprite's own: a row of people, each a photo with its sprite, a place in the middle for the visitor, and a box for words and buttons. */
export function Lineup({ pairs = [], you, account, title, text, words, onFrame, onDrop, box, children }: Props) {
  const { look, night, edge, style } = useLook();
  const people = pairs.slice(0, look.people);
  const left = people.filter((_, i) => i % 2).reverse();
  const right = people.filter((_, i) => i % 2 === 0);
  const done = !!you?.sprite;
  const own = you?.sprite ? spriteSize(you.sprite) : PLACEHOLDER;
  const size = sized(own);

  return (
    <>
      <Scene night={night} />
      <main className={styles.page} style={{ ...style, ...size, ...(box && ({ "--box": box } as CSSProperties)) }} data-done={done} data-group={isGroup(own)} data-empty={!you && !people.length} data-beside={!!people.length && !you?.busy && !done} data-hop={!!you?.busy && look.hop} data-box={!!box} {...dropsOn(onDrop)}>
        <header className={styles.header}>
          <Link href="/" className={styles.name}>
            SpriteBooth
          </Link>
          {account ? <AccountMenu account={account} /> : null}
        </header>
        <div ref={words} tabIndex={words && -1} className={styles.words} aria-live="polite">
          <h1 data-long={title.length > 30}>{title}</h1>
        </div>
        <div className={styles.row}>
          <People people={left} from={-left.length} look={look} edge={edge} />
          {you ? (
            <div className={`${styles.pair} ${styles.you}`} data-alone={!you.photo && (you.busy || done)}>
              {you.photo ? (
                <Photo src={you.photo} alt="Your photo" />
              ) : (
                <div className={styles.photo} onClick={onFrame} data-opens={!!onFrame}>
                  <span className={styles.print}>
                    <Art name="camera" />
                  </span>
                </div>
              )}
              <span className={styles.sprite}>
                {!you.photo && !you.busy && !done ? (
                  <span className={styles.spot} aria-hidden="true">
                    <Art name="down" />
                    <Art name="sign" />
                  </span>
                ) : (
                  <Figure sprite={you.sprite} busy={you.busy} photo={you.photo} look={look} edgeColor={edge} />
                )}
              </span>
            </div>
          ) : null}
          <People people={right} from={1} look={look} edge={edge} />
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

function Photo({ src, alt }: { src: string; alt: string }) {
  return (
    <span className={styles.photo}>
      <span className={styles.print}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the visitor's own file, or an example in its final size */}
        <img src={src} alt={alt} />
      </span>
    </span>
  );
}

/** Examples, for the eye only: the title and the button say what the page does. */
function People({ people, from, look, edge }: { people: Pair[]; from: number; look: Look; edge: string }) {
  return (
    <div className={styles.people} data-left={from < 0} aria-hidden="true">
      {people.map(({ photo, sprite, scale }, i) => (
        <div key={photo} className={styles.pair} style={{ "--turn": from + i, "--scale": scale, ...sized(spriteSize(sprite)) } as CSSProperties}>
          <Photo src={photo} alt="" />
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
    "--yours-s": look.yours,
    "--yours-w": look.yoursWide,
    "--group-s": look.groupYours,
    "--group-w": look.groupYoursWide,
    "--overlap": look.overlap / 100,
    "--drop": `${look.drop}px`,
    "--title-s": `${look.title}px`,
    "--title-w": `${look.titleWide}px`,
    "--hop": `${look.hopTime}ms`,
    "--move": `${look.move}ms`,
    "--moves": look.moves === "eased" ? "cubic-bezier(0.3, 0, 0.1, 1)" : `steps(${Math.max(2, Math.round(look.move / 90))})`,
    "--reveal": `${look.reveal}ms`,
    "--under": `${look.under}px`,
    "--others": look.others / 100,
    "--others-s": look.othersSprite,
    "--others-w": look.othersSpriteWide,
    "--away-s": `${look.away}px`,
    "--away-w": `${look.awayWide}px`,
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
