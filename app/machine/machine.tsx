"use client";

import Link from "next/link";
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Look } from "@/lib/look";
import { both, type Palette } from "@/lib/palette";
import { type Account, AccountMenu } from "../account";
import { dropsOn, useLook } from "../lineup/lineup";
import page from "../lineup/lineup.module.css";
import { Scene } from "../lineup/scene";
import styles from "./machine.module.css";
import { isMaking, type Stage } from "./move";
import { isStill } from "./reshape";

/** What the sign says for each kind of sprite. Only the trainer exists, so the sign doesn't switch yet. */
export const SIGNS = { trainer: "Trainer sprite", overworld: "Overworld sprite" };

export type Sign = keyof typeof SIGNS;

type Props = {
  account?: Account;
  /** For a screen reader, when something happened that only the eye can see. */
  news?: string;
  /** Which of the two machines stands here. */
  face: "input" | "output";
  /** Set while the one becomes the other. */
  stage?: Stage;
  onDrop: (file: File | undefined) => void;
  children: ReactNode;
};

/** The home page: the field, and the machine that stands in it. It stays while one machine becomes the other. */
export function Machine({ account, news, face, stage, onDrop, children }: Props) {
  const { look, night, colors, style } = useLook();
  const place = useRef<HTMLDivElement>(null);
  const was = useRef<{ face: string; top: number; height: number; screen: number; photo: Box | null }>(null);

  // The two machines aren't equally tall, and neither are their screens: only the finished sprite's has the options. So the second one starts where the first one stood, as tall as it was.
  useLayoutEffect(() => {
    const machine = place.current!.querySelector<HTMLElement>("[data-machine]")!;
    const screen = machine.querySelector<HTMLElement>("[data-screen]")!;
    const photo = screen.querySelector<HTMLElement>("[data-photo]")?.parentElement;
    const now = { face, top: machine.getBoundingClientRect().top + scrollY, height: machine.offsetHeight, screen: screen.offsetHeight, photo: photo ? inside(photo, screen) : null };
    const before = was.current;
    was.current = now;
    if (!before || before.face === face || !stage || isStill()) return;
    const how = { duration: look.swap / 2, easing: "ease-out" };
    machine.animate({ height: [`${before.height}px`, `${now.height}px`] }, how);
    screen.animate({ height: [`${before.screen}px`, `${now.screen}px`] }, how);
    // A group's sprite takes the photo another place, so the photo goes there from where it was.
    if (before.photo && now.photo && !same(before.photo, now.photo)) {
      const from = { left: `${before.photo.left - now.photo.left}px`, top: `${before.photo.top - now.photo.top}px`, width: `${before.photo.width}px`, height: `${before.photo.height}px` };
      photo!.firstElementChild!.animate([from, { left: "0px", top: "0px", width: `${now.photo.width}px`, height: `${now.photo.height}px` }], how);
    }
    // Measured again, because the page centers the machine and has already moved it for the height it starts with.
    const top = machine.getBoundingClientRect().top + scrollY;
    place.current!.animate({ transform: [`translateY(${before.top - top}px)`, "none"] }, how);
  });

  return (
    <main className={`${page.page} ${styles.page}`} style={{ ...COLORS, ...times(look), ...style }} {...dropsOn(onDrop)}>
      <Scene colors={colors} night={night} size={look.mini} look={look} state="" feet="calc(50% + 82px)" />
      <header className={`${page.header} ${styles.header}`}>{account ? <AccountMenu account={account} counted /> : null}</header>
      <div ref={place} className={styles.stage}>
        <h1 className={styles.logo}>
          <Link href="/">spritebooth</Link>
        </h1>
        {children}
      </div>
      <div className={styles.unseen} aria-live="polite">
        {news}
      </div>
    </main>
  );
}

type Box = { left: number; top: number; width: number; height: number };
const same = (a: Box, b: Box) => a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
/** Where a part lies on the screen, whatever a flip does to it meanwhile. */
function inside(part: HTMLElement, screen: HTMLElement): Box {
  const box = { left: 0, top: 0, width: part.offsetWidth, height: part.offsetHeight };
  for (let one: HTMLElement | null = part; one && one !== screen; one = one.offsetParent as HTMLElement | null) {
    box.left += one.offsetLeft;
    box.top += one.offsetTop;
  }
  return box;
}

type CabinetProps = {
  sign?: Sign;
  stage?: Stage;
  /** What is on its screen, */
  screen: ReactNode;
  /** the keys under that, */
  keys: ReactNode;
  /** and what stands below the machine, on the grass. */
  children?: ReactNode;
};

/** The machine's body with its sign. */
export function Cabinet({ sign = "trainer", stage, screen, keys, children }: CabinetProps) {
  return (
    <>
      <div className={styles.machine} data-machine data-stage={stage}>
        <div className={styles.sign}>{isMaking(stage) && stage !== "pressed" ? <Bar full={stage === "turn"} /> : <span>{SIGNS[sign]}</span>}</div>
        {screen}
        {keys}
      </div>
      {children ? <div className={styles.below}>{children}</div> : null}
    </>
  );
}

const CELLS = 12;

/** The wait, on the sign. Nobody knows how far a drawing is, so it fills over the usual time and keeps its last cell open until the sprite is there. */
function Bar({ full }: { full: boolean }) {
  const { usual } = useLook().look;
  const [lit, setLit] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setLit((now) => Math.min(now + 1, CELLS - 1)), (usual * 1000) / CELLS);
    return () => clearInterval(timer);
  }, [usual]);
  return (
    <div className={styles.making}>
      Making
      <div className={styles.bar} aria-hidden="true">
        {Array.from({ length: CELLS }, (_, i) => (
          <span key={i} data-lit={full || i < lit} data-next={!full && i === lit} />
        ))}
      </div>
    </div>
  );
}

/** For the styles, which do the flips and the fades. */
const times = ({ flip, flipGap, swap, optionsAt, options, back }: Look) =>
  ({ "--flip": `${flip}ms`, "--flip-gap": `${flipGap}ms`, "--half": `${swap / 2}ms`, "--options-at": `${swap / 2 + optionsAt}ms`, "--options": `${options}ms`, "--back": back / 100 }) as CSSProperties;

const NAMES = ["rim", "ink", "lit", "body", "pill", "screen", "well", "frame", "slot", "slotRing", "sign", "signText", "signGlow", "buy", "warn", "off", "onOff", "coral", "leaf"] satisfies (keyof Palette)[];
const COLORS = Object.fromEntries(NAMES.map((name) => [`--m-${name}`, both(name)]));
