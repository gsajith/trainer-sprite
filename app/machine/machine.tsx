"use client";

import Link from "next/link";
import { createContext, type CSSProperties, type ReactNode, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Look } from "@/lib/look";
import { both, type Palette } from "@/lib/palette";
import { type Account, AccountMenu } from "../account";
import { dropsOn, useLook } from "../lineup/lineup";
import page from "../lineup/lineup.module.css";
import { Scene } from "../lineup/scene";
import styles from "./machine.module.css";
import { comeBack, type Left } from "./back";
import { lastSaid, stand } from "./hand-over";
import { LastPill } from "./pill";
import { isMaking, type Stage } from "./move";
import { boxIn, isStill, restOf, settle, shift, SOFT } from "./reshape";
import { useUnder } from "./under";
import { fuse, sink, turn } from "./sign";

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
  /** For a page with a form: on a wide window the machine stays narrower. */
  narrow?: boolean;
  /** For a page with two machines: on a wide window there is room for both, side by side. */
  double?: boolean;
  /** Takes a file dropped on the page, where there is a use for one. */
  onDrop?: (file: File | undefined) => void;
  children: ReactNode;
};

/** What the sign said last. The machine keeps it, because the sign itself is a new one when the one machine becomes the other. */
type Said = { name: string; side: HTMLElement; hidden: boolean };
const LastSaid = createContext<RefObject<Said | undefined>>({ current: undefined });

/** The home page, a sprite's own and signing in: the field, and the machine that stands in it. It stays while one machine becomes the other. */
export function Machine({ account, counted, news, face, stage, roomy, narrow, double, onDrop, children }: Props) {
  const { look, night, style } = useLook();
  const place = useRef<HTMLDivElement>(null);
  const said = useRef(useState(() => lastSaid() as Said | undefined)[0]);
  const pill = useRef(undefined);
  useLayoutEffect(() => stand(place.current!, said), []);
  const was = useRef<{ face: string; top: number; height: number; screen: number; logo: { x: number; y: number; wide: number; tilt: string }; picture?: Left }>(null);

  // The two machines aren't equally tall, and neither are their screens: only the finished sprite's has the controls. So the second one starts where the first one stood, as tall as it was.
  useLayoutEffect(() => {
    const machine = place.current!.querySelector<HTMLElement>("[data-machine]")!;
    const screen = machine.querySelector<HTMLElement>("[data-screen]")!;
    const logo = place.current!.querySelector("h1")!;
    const shown = machine.querySelector<HTMLCanvasElement>("[data-finished] canvas[role=img]");
    const picture = shown ? { canvas: shown, box: boxIn(shown, machine), screenTop: boxIn(screen, machine).y } : undefined;
    const rest = restOf(logo);
    const now = { picture, face, top: machine.getBoundingClientRect().top + scrollY, height: machine.offsetHeight, screen: screen.offsetHeight, logo: { x: rest.x + logo.offsetWidth / 2, y: rest.y + logo.offsetHeight / 2 - machine.offsetTop, wide: logo.offsetWidth, tilt: getComputedStyle(logo).rotate } };
    const before = was.current;
    was.current = now;
    if (!before || before.face === face || !stage || isStill()) return;
    // Everything goes in the one time and pace, so that nothing gets ahead of what it stands in.
    const how = { duration: stage === "arrive" ? look.travel : look.swap, easing: SOFT };
    const goBack = stage === "unarrive" && before.picture ? comeBack(machine, screen, before.picture) : undefined;
    settle(machine, { height: [`${before.height}px`, `${now.height}px`] }, how);
    settle(screen, { height: [`${before.screen}px`, `${now.screen}px`], boxSizing: ["border-box", "border-box"] }, how);
    goBack?.(how);
    // Measured again, because the page centers the machine and has already moved it for the height it starts with.
    const { top: moved, width } = machine.getBoundingClientRect();
    const [top, scale] = [moved + scrollY, width / machine.offsetWidth]; // the video on /screens draws the page larger
    // The site's name can have another size on each of the two, and its place is measured from the machine, which starts where it was.
    shift(logo, before.logo.x - now.logo.x, before.logo.y - now.logo.y, how);
    settle(logo, { scale: [before.logo.wide / now.logo.wide, 1], rotate: [before.logo.tilt, now.logo.tilt] }, how);
    shift(place.current!, 0, (before.top - top) / scale, how);
  });

  return (
    <>
      <Scene night={night} />
      <main className={`${page.page} ${styles.page}`} data-small={face === "output" && !roomy} style={{ ...COLORS, ...times(look), ...style }} {...dropsOn(onDrop)}>
        <header className={`${page.header} ${styles.header}`}>{account ? <AccountMenu account={account} counted={counted} /> : null}</header>
        <div ref={place} className={styles.stage} data-narrow={narrow} data-double={double}>
          <h1 className={styles.logo}>
            <Link href="/">spritebooth</Link>
          </h1>
          <LastSaid value={said}>
            <LastPill value={pill}>{children}</LastPill>
          </LastSaid>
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
  /** What the sign says in place of the kind of sprite, on a machine that never changes. */
  says?: string;
  /** A plain title in place of the sign. */
  title?: string;
  /** More of the title, where the window is wide. */
  more?: string;
  /** Without the two screws. */
  plain?: boolean;
  stage?: Stage;
  /** The pack keys are out, and the sign asks about coins. */
  buying?: boolean;
  /** Coins have just been paid for, and the sign says so instead. */
  thanks?: boolean;
  /** What is on its screen, */
  screen: ReactNode;
  /** the keys under that, */
  keys: ReactNode;
  /** another box under the machine, */
  box?: ReactNode;
  /** and what stands below, on the grass. */
  children?: ReactNode;
};

/** The machine's body with its sign. */
export function Cabinet({ head, sign, says, title, more, plain, stage, buying, thanks, screen, keys, box, children }: CabinetProps) {
  const place = useRef<HTMLDivElement>(null);
  useUnder(place, stage);
  return (
    <>
      <div ref={place} className={styles.machine} data-machine data-plain={plain} data-stage={stage}>
        {title ? (
          <Title more={more}>{title}</Title>
        ) : (
          <Board sign={sign} says={says} stage={stage} buying={buying} thanks={thanks} />
        )}
        {head}
        {screen}
        {keys}
      </div>
      {box}
      {children ? <div className={styles.below}>{children}</div> : null}
    </>
  );
}

/** The old title goes up behind the machine's upper edge, and the new one comes down from there. The first one is just there. */
function Title({ children: title, more }: { children: string; more?: string }) {
  const [now, setNow] = useState<{ title: string; old?: string }>({ title });
  if (now.title !== title) setNow({ title, old: now.title });
  const lastRef = useContext(LastSaid);
  useLayoutEffect(() => void (lastRef.current = undefined), [lastRef]); // the next sign has nothing to turn from
  return (
    <h2 className={styles.title}>
      <span key={now.title} data-comes={now.old ? "" : undefined}>
        {now.title}
        {more ? <span className={styles.more}> {more}</span> : null}
      </span>
      {now.old ? (
        <span key={`${now.old} old`} data-leaves aria-hidden="true">
          {now.old}
        </span>
      ) : null}
    </h2>
  );
}

/** The sign. It turns over when it has something else to say. A phone's finished screen has none, so there it goes into the screen's box (sign.ts). */
function Board({ sign = "trainer", says, stage, buying, thanks }: Pick<CabinetProps, "sign" | "says" | "stage" | "buying" | "thanks">) {
  const { look } = useLook();
  const board = useRef<HTMLDivElement>(null);
  const lastRef = useContext(LastSaid);
  const name = isMaking(stage) && stage !== "asked" && stage !== "pressed" ? "making" : buying ? (thanks ? "thanks" : "asks") : (says ?? sign);
  useLayoutEffect(() => {
    const box = board.current!;
    const now = { name, side: box.firstElementChild as HTMLElement, hidden: getComputedStyle(box).visibility === "hidden" && !box.parentElement!.querySelector(`:scope > .${styles.block}`) /* which hides it as it turns */ };
    const before = lastRef.current;
    lastRef.current = now;
    if (!before || before.hidden || isStill()) return;
    if (now.hidden) {
      if (stage === "arrive") sink(box, look.travel);
    } else if (before.name !== name) turn(box, before.side, now.side);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it says something else, or is a new one
  }, [name]);
  useLayoutEffect(() => {
    if (stage !== "fall" || isStill() || !getComputedStyle(board.current!).getPropertyValue("--goes")) return;
    return fuse(board.current!, look.fall + look.rest);
  }, [stage, look]);
  return (
    <div ref={board} className={styles.sign}>
      {name === "making" ? <Bar key={name} full={stage === "fall"} /> : <span key={name} data-asks={buying}>{name === "thanks" ? "Thank you!" : name === "asks" ? "Need coins?" : (says ?? SIGNS[sign])}</span>}
    </div>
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

/** For the styles, which do the flips and some of the other motions. */
const times = ({ flip, flipGap, swap, optionsAt, options, back, grow, fall, rest, travel, header, headerWide, headerGap }: Look) =>
  ({ "--flip": `${flip}ms`, "--flip-gap": `${flipGap}ms`, "--half": `${swap / 2}ms`, "--options-at": `${swap / 2 + optionsAt}ms`, "--options": `${options}ms`, "--fall": `${fall + rest}ms`, "--travel": `${travel}ms`, "--name": header / 54, "--name-wide": headerWide / 73, "--name-gap": `${headerGap}px`, "--back": back / 100, "--grow-back": `${(grow * back) / 100}ms` }) as CSSProperties;

const NAMES = ["rim", "ink", "lit", "body", "pill", "screen", "well", "frame", "slot", "slotRing", "tile", "tileRing", "sign", "signText", "signGlow", "buy", "warn", "off", "onOff", "blocked", "wrong", "coral", "leaf", "gold", "link"] satisfies (keyof Palette)[];
const COLORS = Object.fromEntries(NAMES.map((name) => [`--m-${name}`, both(name)]));
