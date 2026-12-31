"use client";

import Link from "next/link";
import { createContext, type MouseEvent, type Ref, type RefObject, useContext, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { LOOK } from "@/lib/look";
import styles from "./machine.module.css";
import { isStill } from "./reshape";

type Words = { words: Element; wide: number };
/** The pill in view on this machine. The machine keeps it, because the pill itself is a new one when the one machine becomes the other. */
export const LastPill = createContext<RefObject<(Words & { pill: HTMLElement }) | undefined>>({ current: undefined });

/** The pill hangs on ropes over the machine's top: it goes up the front, over the edge and back along the top, and comes the same way in reverse. */
export const LIFT: Keyframe[] = [
  { transform: "perspective(600px) rotateX(0deg) translateY(0)", visibility: "visible" },
  { transform: "perspective(600px) rotateX(90deg) translateY(-18px)", offset: 0.7 },
  { transform: "perspective(600px) rotateX(90deg) translateY(-40px)", visibility: "visible" },
];
const lift: KeyframeAnimationOptions = { duration: LOOK.swap / 2, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" };
export const lower = { ...lift, delay: LOOK.swap / 4, direction: "reverse", fill: "backwards" } satisfies KeyframeAnimationOptions;

/** The pill stays where it is, and its words become the new ones. */
export function reword(pill: HTMLElement, { words, wide }: Words) {
  const [own, ...older] = [...pill.children] as HTMLElement[];
  older.forEach((one) => one.remove());
  const copy = words.cloneNode(true) as HTMLElement;
  copy.ariaHidden = "true";
  Object.assign(copy.style, { position: "absolute", top: `${own.offsetTop}px`, left: `${own.offsetLeft}px` });
  pill.append(copy);
  pill.animate({ width: [`${wide}px`, `${pill.offsetWidth}px`], boxSizing: ["border-box", "border-box"] }, { duration: 120, easing: "ease-out" });
  own.animate({ opacity: [0, 1] }, { duration: 180, delay: 60, fill: "backwards" });
  copy.animate({ opacity: [1, 0] }, { duration: 150, fill: "forwards" }).onfinish = () => copy.remove();
}

type Props = {
  children: string;
  /** Said to a screen reader after the words. */
  more?: string;
  /** It leads back, so it has the ‹. */
  back?: boolean;
  /** Pulled up and away. */
  gone?: boolean;
  /** It stays in view but can't be pressed now. */
  off?: boolean;
  /** Makes it a link. */
  href?: string;
  onClick?: (event: MouseEvent) => void;
  ref?: Ref<HTMLElement>;
};

/** The one pill on the machine's upper left edge: "Back", "Change" and "New photo". Its place is in the styles once, so that it is the same on every screen. */
export function Pill({ children, more, back, gone = false, off, href, onClick, ref }: Props) {
  const place = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => place.current!);
  // It leaves with the words that it had.
  const [says, setSays] = useState({ children, more, back });
  if (!gone && says.children !== children) setSays({ children, more, back });
  const lastRef = useContext(LastPill);
  const stood = useRef(false); // how it comes onto a new page is that page's matter (hand-over.ts, entrance.tsx)
  useLayoutEffect(() => {
    const pill = place.current!;
    const before = lastRef.current;
    const words = pill.firstElementChild!.cloneNode(true) as Element;
    const now = gone ? undefined : { pill, words, wide: pill.offsetWidth };
    lastRef.current = now;
    if (now && before && before.pill !== pill) pill.dataset.stays = "";
    if (!isStill()) {
      if (now && before && before.words.textContent !== words.textContent) reword(pill, before);
      else if (now && !before && stood.current) pill.animate(LIFT, lower);
      else if (!now && before?.pill === pill) pill.animate(LIFT, lift);
    }
    stood.current = true;
    return () => queueMicrotask(() => lastRef.current === now && (lastRef.current = undefined));
  }, [gone, says, lastRef]);

  const all = {
    className: styles.pill,
    "data-pill": "",
    "data-gone": gone || undefined,
    "data-off": off || undefined,
    inert: gone || off,
    onClick,
    children: (
      <span className={styles.words}>
        {says.back ? (
          <span className={styles.chevron} aria-hidden="true">
            ‹
          </span>
        ) : null}
        <span>
          {says.children}
          {says.more ? <span className={styles.unseen}> {says.more}</span> : null}
        </span>
      </span>
    ),
  };
  return href ? <Link ref={place as Ref<HTMLAnchorElement>} href={href} {...all} /> : <button ref={place as Ref<HTMLButtonElement>} type="button" {...all} />;
}
