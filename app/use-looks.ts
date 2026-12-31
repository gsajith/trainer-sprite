import { useEffect } from "react";

/** How often a page looks again, and for how long unless said, in milliseconds. */
const LOOKS = { every: 4000, until: 5 * 60_000 };

/** Reads the page again and again while it `waits` for something: the coins of a payment, which come once that is confirmed, or a sprite whose start got no answer. */
export function useLooks(waits: boolean, refresh: () => void, until = LOOKS.until) {
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(refresh, LOOKS.every);
    const end = setTimeout(() => clearInterval(timer), until);
    return () => {
      clearInterval(timer);
      clearTimeout(end);
    };
  }, [waits, refresh, until]);
}
