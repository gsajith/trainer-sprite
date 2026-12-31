// What a tab keeps in session storage while its visitor is on Stripe's page or on the way home, for the home page and the page of packs.
import { forgetPhoto } from "@/lib/kept-photo";
import { COINS_WAIT } from "@/lib/pack";
import type { SpriteError } from "@/lib/sprite-api";
import { reportBack } from "./report-stage";

/** The credits before a visit to the checkout, to tell afterwards how many came. */
export const BEFORE_BUYING = "credits-before";
/** Who opened the checkout from the pack keys, `buyer()`. Backing out leads that buyer to the keys again. */
export const FROM_KEYS = "from-pack-keys";
/** The attempt that left for the checkout from the pack keys (lib/attempts.ts). */
export const LEFT = "attempt-left";
/** The attempt that came back from paying, until its coins are there. Another checkout can be opened meanwhile. Empty when this tab doesn't know which that was, and once another photo was chosen. */
export const PAID = "attempt-paid";

/** The way to the home page, which keeps the word about a payment that is still waited for. Without it the wait would end, and the buyer could pay twice. */
export const homeAddress = () => (sessionStorage.getItem(PAID) === null ? "/" : `/?${COINS_WAIT}`);

/** Who left for the checkout from the page of packs and the credits they had, as JSON. */
export const LEFT_PACKS = "left-coins-page";
/** The attempt that they left with. */
export const PACKS_ATTEMPT = "attempt-coins-page";
/** The error that ended a drawing on the sprite's own page, for the home page, which says it once. */
const FAILED = "sprite-failed";
export const tellHome = (error: SpriteError) => sessionStorage.setItem(FAILED, error);
export function toldHome() {
  const error = sessionStorage.getItem(FAILED) as SpriteError | null;
  sessionStorage.removeItem(FAILED);
  return error;
}

export function forgetBuying() {
  for (const note of [BEFORE_BUYING, FROM_KEYS, LEFT, PAID]) sessionStorage.removeItem(note);
}

/** A pack was paid for on the page of packs, so nothing of an earlier checkout from the pack keys turns up on the home page any more. */
export function forgetPackKeys() {
  reportBack(LEFT);
  forgetBuying();
  forgetPhoto();
}

/** A payment from the page of packs that isn't confirmed yet leads to the home page. That waits for it as for one of its own, without a photo. */
export function waitForPacks() {
  const left = sessionStorage.getItem(LEFT_PACKS);
  if (!left || location.search.slice(1) !== COINS_WAIT) return;
  const { by, had } = JSON.parse(left) as { by: string; had: number };
  forgetPackKeys();
  sessionStorage.setItem(BEFORE_BUYING, String(had));
  sessionStorage.setItem(FROM_KEYS, by);
  sessionStorage.setItem(PAID, "");
  sessionStorage.removeItem(LEFT_PACKS);
  sessionStorage.removeItem(PACKS_ATTEMPT);
}
