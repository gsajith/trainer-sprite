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
  /** The machine shows a member's coins itself, so the header doesn't. */
  counted?: boolean;
  /** For a screen reader, when something happened that only the eye can see. */
  news?: string;
  /** Which of the two machines stands here. */
  face: "input" | "output";
  /** Set while the one becomes the other. */
  stage?: Stage;
  /** For the video on /screens, whose frame has room for the full name whatever the window has. */
  roomy?: boolean;
  /** Takes a file dropped on the page, where there is a use for one. */
  onDrop?: (file: File | undefined) => void;
  children: ReactNode;
};

/** The home page and a sprite's own: the field, and the machine that stands in it. It stays while one machine becomes the other. */
export function Machine({ account, counted, news, face, stage, roomy, onDrop, children }: Props) {
  const { look, night, style } = useLook();
  const place = useRef<HTMLDivElement>(null);
  const was = useRef<{ face: string; top: number; height: number; screen: number; logo: { x: number; y: number; wide: number; tilt: string } }>(null);

  // The two machines aren't equally tall, and neither are their screens: only the finished sprite's has the controls. So the second one starts where the first one stood, as tall as it was.
  useLayoutEffect(() => {
    const machine = place.current!.querySelector<HTMLElement>("[data-machine]")!;
    const screen = machine.querySelector<HTMLElement>("[data-screen]")!;
    const logo = place.current!.querySelector("h1")!;
    const now = { face, top: machine.getBoundingClientRect().top + scrollY, height: machine.offsetHeight, screen: screen.offsetHeight, logo: { x: logo.offsetLeft + logo.offsetWidth / 2, y: logo.offsetTop + logo.offsetHeight / 2 - machine.offsetTop, wide: logo.offsetWidth, tilt: getComputedStyle(logo).rotate } };
    const before = was.current;
    was.current = now;
    if (!before || before.face === face || !stage || isStill()) return;
    const how = { duration: stage === "arrive" ? look.travel : look.swap / 2, easing: "ease-out" };
    machine.animate({ height: [`${before.height}px`, `${now.height}px`] }, how);
    screen.animate({ height: [`${before.screen}px`, `${now.screen}px`] }, how);
    // Measured again, because the page centers the machine and has already moved it for the height it starts with.
    const { top: moved, width } = machine.getBoundingClientRect();
    const [top, scale] = [moved + scrollY, width / machine.offsetWidth]; // the video on /screens draws the page larger
    // The site's name can have another size on each of the two, and its place is measured from the machine, which starts where it was.
    logo.animate({ translate: [`${before.logo.x - now.logo.x}px ${before.logo.y - now.logo.y}px`, "none"], scale: [before.logo.wide / now.logo.wide, 1], rotate: [before.logo.tilt, now.logo.tilt] }, how);
    place.current!.animate({ transform: [`translateY(${(before.top - top) / scale}px)`, "none"] }, how);
  });

  return (
    <>
      <Scene night={night} />
      <main className={`${page.page} ${styles.page}`} data-small={face === "output" && !roomy} style={{ ...COLORS, ...times(look), ...style }} {...dropsOn(onDrop)}>
        <header className={`${page.header} ${styles.header}`}>{account ? <AccountMenu account={account} counted={counted} /> : null}</header>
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
    </>
  );
}

type CabinetProps = {
  /** A tab on the machine's upper edge. */
  head?: ReactNode;
  sign?: Sign;
  stage?: Stage;
  /** The pack keys are out, and the sign asks about coins. */
  buying?: boolean;
  /** What is on its screen, */
  screen: ReactNode;
  /** the keys under that, */
  keys: ReactNode;
  /** and what stands below the machine, on the grass. */
  children?: ReactNode;
};

/** The machine's body with its sign. */
export function Cabinet({ head, sign = "trainer", stage, buying, screen, keys, children }: CabinetProps) {
  return (
    <>
      <div className={styles.machine} data-machine data-stage={stage}>
        <div className={styles.sign} data-asks={buying}>
          {isMaking(stage) && stage !== "pressed" ? <Bar full={stage === "fall"} /> : <span>{buying ? "Need coins?" : SIGNS[sign]}</span>}
        </div>
        {head}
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
const times = ({ flip, flipGap, swap, optionsAt, options, back, fall, rest, travel, header, headerWide, headerGap }: Look) =>
  ({ "--flip": `${flip}ms`, "--flip-gap": `${flipGap}ms`, "--half": `${swap / 2}ms`, "--options-at": `${swap / 2 + optionsAt}ms`, "--options": `${options}ms`, "--fall": `${fall + rest}ms`, "--travel": `${travel}ms`, "--name": header / 54, "--name-wide": headerWide / 73, "--name-gap": `${headerGap}px`, "--back": back / 100 }) as CSSProperties;

const NAMES = ["rim", "ink", "lit", "body", "pill", "screen", "well", "frame", "slot", "slotRing", "sign", "signText", "signGlow", "buy", "warn", "off", "onOff", "blocked", "wrong", "coral", "leaf", "gold", "link"] satisfies (keyof Palette)[];
const COLORS = Object.fromEntries(NAMES.map((name) => [`--m-${name}`, both(name)]));
