import { useEffect } from "react";

/** How often a page looks whether a payment has been confirmed, and for how long, in milliseconds. */
const LOOKS = { every: 4000, until: 5 * 60_000 };

/** Reads the page again and again while it `waits` for the coins of a payment, which come once that is confirmed. */
export function useLooks(waits: boolean, refresh: () => void) {
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(refresh, LOOKS.every);
    const end = setTimeout(() => clearInterval(timer), LOOKS.until);
    return () => {
      clearInterval(timer);
      clearTimeout(end);
    };
  }, [waits, refresh]);
}
