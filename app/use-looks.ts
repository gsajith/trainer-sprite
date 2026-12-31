import { useEffect } from "react";

/** How often a page looks whether a payment has been confirmed, in milliseconds: so many `times` quickly, about five minutes, and `then` more slowly for as long as it is open. */
const LOOKS = { every: 4000, times: 75, then: 30_000 };

/** Reads the page again and again while it `waits` for the coins of a payment, which come once that is confirmed, or for a sprite whose start got no answer. `until` ends that after so many milliseconds, with a last look when the visitor comes back later. Not in a tab that nobody sees: that one looks at once when the visitor comes back to it. */
export function useLooks(waits: boolean, refresh: () => void, until?: number) {
  useEffect(() => {
    if (!waits) return;
    let timer: ReturnType<typeof setTimeout>;
    let looks = 0;
    let over = false;
    const next = () => (timer = setTimeout(look, looks++ < LOOKS.times ? LOOKS.every : LOOKS.then));
    const look = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      refresh();
      if (over) stop();
      else next();
    };
    next();
    document.addEventListener("visibilitychange", look);
    const stop = () => {
      clearTimeout(timer);
      clearTimeout(end);
      document.removeEventListener("visibilitychange", look);
    };
    const last = () => {
      over = true;
      if (!document.hidden) stop();
    };
    const end = until ? setTimeout(last, until) : undefined;
    return stop;
  }, [waits, refresh, until]);
}
