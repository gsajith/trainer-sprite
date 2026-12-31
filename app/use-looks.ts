import { useEffect } from "react";

/** How often a page looks whether a payment has been confirmed, in milliseconds: so many `times` quickly, about five minutes, and `then` more slowly for as long as it is open. */
const LOOKS = { every: 4000, times: 75, then: 30_000 };

/** Reads the page again and again while it `waits` for the coins of a payment, which come once that is confirmed. Not in a tab that nobody sees: that one looks at once when the visitor comes back to it. */
export function useLooks(waits: boolean, refresh: () => void) {
  useEffect(() => {
    if (!waits) return;
    let timer: ReturnType<typeof setTimeout>;
    let looks = 0;
    const next = () => (timer = setTimeout(look, looks++ < LOOKS.times ? LOOKS.every : LOOKS.then));
    const look = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      refresh();
      next();
    };
    next();
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [waits, refresh]);
}
