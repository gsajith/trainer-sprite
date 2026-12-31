"use client";

import { usePathname } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { isStill } from "./machine/reshape";
import styles from "./over.module.css";

/** The part of the page that a policy page can lie over. */
const PAGE = "page";
/** How far things slide, in pixels. */
const WAY = 56;

/** The policy pages open now, the last one on top. */
const open: string[] = [];
/** What had the focus when the first of them came. */
let left: Element | null = null;
/** The browser has already shown the way itself, such as a phone's swipe back. */
let shown = false;

/** Whether the first page has been there. */
let loaded = false;
const moves = () => !shown && !isStill();

/** The way led here through the browser's history, until the next page is there. What comes before this page is not known then, and can be the payment page. */
let traveled = false;
/** Whether a link on another page of the site led to the page that is coming in. Asked in its layout effects. */
export const cameByLink = () => loaded && !traveled;

/** Set for a policy page that lies over another page. */
const Lies = createContext(false);
export const useLiesOver = () => useContext(Lies);

/** Around every page. */
export function Page({ children }: { children: ReactNode }) {
  useEffect(() => {
    loaded = true;
    const hear = (event: PopStateEvent) => {
      traveled = true;
      shown = event.hasUAVisualTransition;
      setTimeout(() => (shown = false), 1000); // the page can take a moment to follow
    };
    addEventListener("popstate", hear);
    return () => removeEventListener("popstate", hear);
  }, []);
  const path = usePathname();
  useEffect(() => void (traveled = false), [path]); // after the new page's own layout effects
  return <div id={PAGE} className={styles.page}>{children}</div>;
}

const slides = (part: Element | null | undefined, from: number) =>
  void part?.animate({ opacity: [0, 1], translate: [`${from}px`, "0px"] }, { duration: 320, delay: 80, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "backwards" });
const leaves = (part: Element | null | undefined, to: number) => part?.animate({ opacity: [1, 0], translate: ["0px", `${to}px`] }, { duration: 170, easing: "ease-in" });

/** A copy of what goes away, which slides out in its place. */
function leaveCopy(part: HTMLElement, scrollTop: number, to: number) {
  const copy = part.cloneNode(true) as HTMLElement;
  copy.inert = true;
  document.body.append(copy);
  // A copied canvas is empty, and what comes in on a page would come in again.
  const drawn = part.querySelectorAll("canvas");
  copy.querySelectorAll("canvas").forEach((canvas, i) => drawn[i].width && drawn[i].height && canvas.getContext("2d")?.drawImage(drawn[i], 0, 0));
  copy.getAnimations({ subtree: true }).forEach((move) => move.effect?.getComputedTiming().endTime !== Infinity && move.finish());
  copy.scrollTop = scrollTop;
  leaves(copy.querySelector("main"), to)!.onfinish = () => copy.remove();
}

/** A policy page over the page whose link led to it. That page stays as it is, with its photo and its drawing, and is there again on the way back. */
export function Over({ path, children }: { path: string; children: ReactNode }) {
  // Next.js leaves this up when a link in it leads elsewhere.
  if (usePathname() !== path) return null;
  return <Layer path={path}>{children}</Layer>;
}

/** Shows the page again that a policy page lay over or stood in for. */
function comesBack() {
  const below = document.querySelector(`#${PAGE} main`);
  below?.getAnimations().forEach((move) => move.cancel());
  slides(below, -WAY);
}

function Layer({ path, children }: { path: string; children: ReactNode }) {
  const layer = useRef<HTMLDivElement>(null);
  const came = useRef(false);
  useLayoutEffect(() => {
    const here = layer.current!;
    const page = document.getElementById(PAGE)!;
    if (!came.current) {
      came.current = true;
      const isBack = open.at(-2) === path;
      if (isBack) open.pop();
      else open.push(path);
      const covered = "covered" in page.dataset;
      if (!covered) left = document.activeElement;
      page.dataset.covered = "";
      page.inert = true;
      here.focus({ preventScroll: true });
      if (moves()) {
        slides(here.querySelector("main"), isBack ? -WAY : WAY);
        if (!covered) leaves(page.querySelector("main"), -WAY);
      }
    }
    return () => {
      const { scrollTop } = here; // gone once it is off the page
      const way = moves();
      queueMicrotask(() => {
        if (here.isConnected) return; // React only tries its effects twice on the dev server
        const top = document.querySelector(`.${styles.over}:not([inert])`);
        if (way) leaveCopy(here, scrollTop, top && open.includes(path) ? -WAY : WAY);
        if (top) return;
        open.length = 0;
        delete page.dataset.covered;
        page.inert = false;
        // What had it can be gone, such as the key that started a drawing. Then the keyboard goes on from the top of the page.
        const next = left?.isConnected ? left : page.querySelector("main");
        if (next instanceof HTMLElement) {
          if (next.matches("main")) next.tabIndex = -1;
          next.focus({ preventScroll: true });
        }
        if (way) comesBack();
      });
    };
  }, [path]);
  return (
    <div ref={layer} className={styles.over} tabIndex={-1}>
      <Lies value={true}>{children}</Lies>
    </div>
  );
}

/** In a page with the Back key that lies over nothing, such as the page of packs, or a policy page that somebody came straight to: it slides too, once it isn't the first page. */
export function Alone() {
  useLayoutEffect(() => {
    const here = document.querySelector<HTMLElement>(`#${PAGE} main`);
    if (loaded && moves()) slides(here, WAY);
    return () => {
      const at = scrollY;
      const way = moves() && !document.querySelector(`#${PAGE}[data-covered]`); // under a policy page nobody sees it go
      queueMicrotask(() => {
        if (!here || here.isConnected || !way) return;
        const layer = document.createElement("div");
        layer.className = styles.over;
        layer.append(here);
        leaveCopy(layer, at, WAY);
        comesBack();
      });
    };
  }, []);
  return null;
}
