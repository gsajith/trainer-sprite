import { COINS_ADDED, COINS_WAIT } from "@/lib/pack";

/** Takes the return route's word about a payment out of the address of `page`, so that a reload doesn't hear it again. In a moment, because a page's first effects run before the router listens to the history. A change that it doesn't hear of wipes its notes on this entry, and then Back from a policy page does nothing. */
export function clearWord(page: string) {
  queueMicrotask(() => {
    if (location.pathname === page && [COINS_ADDED, COINS_WAIT].includes(location.search.slice(1).split("&attempt=")[0])) history.replaceState(null, "", page);
  });
}
