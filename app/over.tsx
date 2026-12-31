"use client";

import { usePathname } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef } from "react";
import styles from "./over.module.css";

/** The part of the page that a policy page can lie over. */
const PAGE = "page";

/** What had the focus when the first of them came. */
let left: Element | null = null;
/** The browser has already shown the way itself, such as a phone's swipe back. */
let shown = false;

/** Whether the first page has been there. */
let loaded = false;
/** Whether the way to the page that is coming in has been shown like that. */
export const wasShown = () => shown;

/** The way led here through the browser's history, until the next page is there. What comes before this page is not known then, and can be the payment page. */
let traveled = false;
/** The page before. */
let last = "";
/** Whether a link on another page of the site led to the page that is coming in, and leads back. Signing in doesn't: its pages send somebody who is signed in on to here again. Asked in its layout effects. */
export const cameByLink = () => loaded && !traveled && !(last.startsWith("/sign-in") && location.pathname === "/account");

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
  useEffect(() => {
    // After the new page's own layout effects.
    traveled = false;
    last = path;
  }, [path]);
  return <div id={PAGE} className={styles.page}>{children}</div>;
}

/** A policy page over the page whose link led to it. That page stays as it is, with its photo and its drawing, and is there again on the way back. */
export function Over({ path, children }: { path: string; children: ReactNode }) {
  // Next.js leaves this up when a link in it leads elsewhere.
  if (usePathname() !== path) return null;
  return <Layer>{children}</Layer>;
}

function Layer({ children }: { children: ReactNode }) {
  const layer = useRef<HTMLDivElement>(null);
  const came = useRef(false);
  useLayoutEffect(() => {
    const here = layer.current!;
    const page = document.getElementById(PAGE)!;
    if (!came.current) {
      came.current = true;
      if (!("covered" in page.dataset)) left = document.activeElement;
      page.dataset.covered = "";
      page.inert = true;
      here.focus({ preventScroll: true });
    }
    return () => {
      queueMicrotask(() => {
        if (here.isConnected) return; // React only tries its effects twice on the dev server
        if (document.querySelector(`.${styles.over}`)) return; // another policy page took its place
        delete page.dataset.covered;
        page.inert = false;
        // What had it can be gone, such as the key that started a drawing. Then the keyboard goes on from the top of the page.
        const next = left?.isConnected ? left : page.querySelector("main");
        if (next instanceof HTMLElement) {
          if (next.matches("main")) next.tabIndex = -1;
          next.focus({ preventScroll: true });
        }
      });
    };
  }, []);
  return (
    <div ref={layer} className={styles.over} tabIndex={-1}>
      <Lies value={true}>{children}</Lies>
    </div>
  );
}
