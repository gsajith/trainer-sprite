// What a tab keeps in session storage while its visitor is on Stripe's page or on the way home, for the home page and the page of packs.
import { bringPhoto, forgetPhoto, forgetPhotos } from "@/lib/kept-photo";
import { COINS_WAIT } from "@/lib/pack";
import type { SpriteError } from "@/lib/sprite-api";
import { reportBack } from "./report-stage";

/** The credits before a visit to the checkout, to tell afterwards how many came. */
export const BEFORE_BUYING = "credits-before";
/** Who opened the checkout from the pack keys, `buyer()`. Backing out leads that buyer to the keys again. */
export const FROM_KEYS = "from-pack-keys";
/** The attempt that left for the checkout from the pack keys (lib/attempts.ts). */
export const LEFT = "attempt-left";
/** The wait for the coins of a payment that isn't confirmed yet, as JSON. */
const WAIT = "coins-wait";
/** How long that lasts. Meanwhile the home page makes no sprite. The coins still come after it, only without a word. */
const WAIT_TIME = 30 * 60_000;
type Wait = {
  by: string;
  /** Their credits before that checkout. */
  had: number;
  /** The attempt that paid. Empty when this tab doesn't know which that was, and once another photo was chosen. */
  attempt: string;
  /** When it is over, by this browser's clock. */
  until: number;
};

/** The payment that this tab waits for, whatever the address says and whichever checkout was opened since. Also one whose time is over, because its coins can have come by then. */
export function waited(): Wait | undefined {
  const wait = sessionStorage.getItem(WAIT);
  return wait ? (JSON.parse(wait) as Wait) : undefined;
}
export const isOver = ({ until }: Wait) => Date.now() >= until;
const keepWait = (wait: Wait) => sessionStorage.setItem(WAIT, JSON.stringify(wait));
export const startWait = (wait: Omit<Wait, "until">) => keepWait({ ...wait, until: Date.now() + WAIT_TIME });
export const endWait = () => sessionStorage.removeItem(WAIT);

/** The next sprite isn't of the photo that was paid for. */
export function forgetPaidAttempt() {
  const wait = waited();
  if (wait) keepWait({ ...wait, attempt: "" });
}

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

/** The address says that the payment of the attempt kept under `key` isn't confirmed yet. A link from somebody else can't name that number, so it starts no wait. */
export function isUnconfirmed(key: string) {
  const attempt = sessionStorage.getItem(key);
  return !!attempt && location.search.slice(1) === `${COINS_WAIT}&attempt=${attempt}`;
}

/** The visit to the checkout is over. A payment that is waited for has its own note. */
export function forgetVisit() {
  for (const note of [BEFORE_BUYING, FROM_KEYS, LEFT]) sessionStorage.removeItem(note);
}

/** A pack was paid for on the page of packs, so nothing of an earlier checkout from the pack keys turns up on the home page any more. */
export function forgetPackKeys() {
  reportBack(LEFT);
  forgetVisit();
  endWait();
  forgetPhoto();
}

/** A payment from the page of packs that isn't confirmed yet leads to the home page. That waits for it as for one of its own. */
export function waitForPacks() {
  const left = sessionStorage.getItem(LEFT_PACKS);
  if (!left || !isUnconfirmed(PACKS_ATTEMPT)) return;
  const { by, had } = JSON.parse(left) as { by: string; had: number };
  forgetPackKeys();
  startWait({ by, had, attempt: "" });
  sessionStorage.removeItem(LEFT_PACKS);
  sessionStorage.removeItem(PACKS_ATTEMPT);
}

/** Drops what is of somebody other than this visitor, such as after a session that has ended. Their own photo is back from the checkout. */
export function forgetOthers(visitor: string) {
  const left = sessionStorage.getItem(LEFT_PACKS);
  const owners = [waited()?.by, sessionStorage.getItem(FROM_KEYS), left && (JSON.parse(left) as { by: string }).by];
  if (owners.some((by) => by && by !== visitor)) forgetNotes();
  bringPhoto(visitor);
}

/** The member goes, and the notes name them. */
export function forgetBuyer() {
  forgetNotes();
  forgetPhotos();
}

function forgetNotes() {
  forgetPackKeys();
  sessionStorage.removeItem(LEFT_PACKS);
  sessionStorage.removeItem(PACKS_ATTEMPT);
}
