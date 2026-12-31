"use client";

import Link from "next/link";
import { createContext, type MouseEvent, type Ref, type RefObject, useContext, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { LOOK } from "@/lib/look";
import styles from "./machine.module.css";
import { isStill } from "./reshape";

type Words = { words: Element; wide: number };
type Stood = Words & { pill: HTMLElement; left: number; top: number };
/** The pill in view on this machine. The machine keeps it, because the pill itself is a new one when the one machine becomes the other. */
export const LastPill = createContext<RefObject<Stood | undefined>>({ current: undefined });

/** It grows out of nothing and shrinks away again. */
export const GROW = { scale: [0, 1] };
export const SHRINK = { scale: [1, 0], visibility: ["visible", "visible"] };
export const grows = { duration: 220, delay: LOOK.swap / 4, easing: "cubic-bezier(0.3, 1.5, 0.6, 1)", fill: "backwards" } satisfies KeyframeAnimationOptions;
export const shrinks: KeyframeAnimationOptions = { duration: 150, easing: "ease-in" };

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
  /** It shrinks away. */
  gone?: boolean;
  /** It stays in view but can't be pressed now. */
  off?: boolean;
  /** Makes it a link. */
  href?: string;
  onClick?: (event: MouseEvent) => void;
  ref?: Ref<HTMLElement>;
};

/** The one pill in the screen's upper left corner, or in the machine's where that has no dark screen: "Back", "Change" and "New photo". Its place is in the styles once, so that it is the same on every screen. */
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
    const now = gone ? undefined : { pill, words, wide: pill.offsetWidth, left: pill.offsetLeft, top: pill.offsetTop };
    lastRef.current = now;
    if (now && before && before.pill !== pill) pill.dataset.stays = "";
    if (!isStill()) {
      if (now && before && before.words.textContent !== words.textContent) reword(pill, before);
      else if (now && !before && stood.current) pill.animate(GROW, grows);
      else if (!now && before?.pill === pill) pill.animate(SHRINK, shrinks);
      // A phone's finished screen has no sign over it, so its corner is higher up on the machine.
      if (now && before && before.top !== now.top) pill.animate({ translate: [`${before.left - now.left}px ${before.top - now.top}px`, "0px 0px"] }, { duration: LOOK.travel, easing: "ease-out" });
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
