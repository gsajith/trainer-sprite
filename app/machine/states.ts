import type { Step as SignInStep } from "../sign-in/sign-in-form";
import type { State } from "../sprite-screen";

/*
 * Every state that the machine can stand in, on every page for visitors, and every way from one to another, with the motions it is made of.
 * Nothing on the site runs from this. hand-over.ts moves the machine between pages, and each part moves itself inside one. This is what docs/ways.md is
 * made from (states.test.ts), and what a new page or step has to be added to.
 */

type Shows = {
  /** The addresses it can stand at. */
  pages: readonly string[];
  /** The words on the sign, or the plain title that some pages have in its place. */
  sign?: string;
  title?: string;
  screen: string;
  keys?: string;
  /** One that isn't always there says so after ", when". */
  pill?: string;
  /** The machine is narrower on a wide window. */
  narrow?: true;
  /** "Your sprites" stands under it, for somebody who has some. */
  box?: true;
};

const HOME = { pages: ["/"], box: true } as const;
const SIGN_IN = { pages: ["/sign-in"], title: "Sign in", narrow: true, pill: "Back" } as const;
const SPRITE = "/sprite/[run]";
const ROW = "a spot for the photo, and the examples";
const PHOTO = "the photo, and the examples";

export const STATES = {
  empty: { ...HOME, sign: "Trainer sprite", screen: ROW, keys: "Choose a photo, coin slot" },
  chosen: { ...HOME, sign: "Trainer sprite", screen: PHOTO, keys: "Make my sprite, coin slot", pill: "Change" },
  checking: { ...HOME, sign: "Trainer sprite, then a bar", screen: `${PHOTO}, and as the machine grows the photo alone`, keys: "One moment..., coin slot, until the coin is in" },
  warned: { ...HOME, sign: "Trainer sprite", screen: `${PHOTO}, with a yellow strip`, keys: "Continue anyway, coin slot", pill: "Change" },
  "photo refused": { ...HOME, sign: "Trainer sprite", screen: `${PHOTO} or its spot, with a strip`, keys: "Choose a photo, coin slot", pill: "Change, when there is a photo" },
  "drawing failed": { ...HOME, sign: "Trainer sprite", screen: `${PHOTO} or its spot, with a strip`, keys: "Make my sprite, off when no more can be made today, or Choose a photo, coin slot", pill: "Change, when there is a photo" },
  "payment open": { ...HOME, sign: "Trainer sprite", screen: `${PHOTO} or its spot, with a yellow strip`, keys: "One moment..., coin slot", pill: "Change, when there is a photo" },
  "out of coins": { ...HOME, sign: "Need coins?", screen: "the chest and its words, beside a chosen photo, with a strip when the checkout didn't open", keys: "the packs, one of them Opening checkout after a press", pill: "Back" },
  "coin dialog": { ...HOME, sign: "Trainer sprite", screen: `${PHOTO} or its spot, under a dialog with the packs, with a strip in that when the checkout didn't open`, keys: "in the dialog, the packs, one of them Opening checkout after a press, and Close", pill: "Change, when there is a photo" },
  making: { pages: ["/", SPRITE], sign: "a bar", screen: "the chosen photo, large, with a light that goes up and down it, or one box without a photo, and how long it takes" },
  "making on its page": { pages: [SPRITE], sign: "a bar", screen: "one box, and how long it takes", pill: "Back, when it was opened from the box" },
  finished: { pages: ["/", SPRITE], sign: "Trainer sprite, not on a phone", screen: "the picture and its controls", keys: "the keys that save it", pill: "New photo, or Back when it was opened from the box" },
  "somebody else's": { pages: [SPRITE], sign: "Trainer sprite, not on a phone", screen: "the picture and its controls", keys: "the keys that save it" },
  gone: { pages: [SPRITE], sign: "No sprite here", screen: "words", keys: "Make a sprite" },
  packs: { pages: ["/coins"], sign: "Need coins?", screen: "the chest and its words, with a strip when the checkout didn't open", keys: "the packs, one of them Opening checkout after a press", pill: "Back", box: true },
  paid: { pages: ["/coins"], sign: "Thank you!", screen: "the chest and how many coins came", keys: "Back to home, coin slot", box: true },
  "sign in": { ...SIGN_IN, screen: "the email key and Google's, with a strip after a problem" },
  typing: { ...SIGN_IN, screen: "the email field, its key and Google's, with a strip after a problem" },
  sending: { ...SIGN_IN, screen: "as typing, with the key off" },
  "link sent": { ...SIGN_IN, title: "Link sent", screen: "words, the key for another email and Google's" },
  "link opened": { pages: ["/sign-in/link"], title: "Sign in", screen: "words", keys: "Sign in", narrow: true },
  account: { pages: ["/account"], title: "Your account", screen: "the address and the coins", keys: "Buy more coins", narrow: true, pill: "Back" },
  deleted: { pages: ["/account/deleted"], title: "Your account is deleted", screen: "the key Make a sprite", narrow: true },
  privacy: { pages: ["/privacy"], title: "Privacy", screen: "text", pill: "Back" },
  terms: { pages: ["/terms"], title: "Terms", screen: "text", pill: "Back" },
  pricing: { pages: ["/pricing"], title: "Free features, or Free on a phone, under a wide sign: Pricing", screen: "a card for each free feature, and a second machine with what coins buy and the packs, one of them Opening checkout after a press, with a strip when the checkout didn't open", pill: "Back" },
} satisfies Record<string, Shows>;
export type Name = keyof typeof STATES;
/** The same, for looking things up in it. */
export const shows = (name: Name): Shows => STATES[name];

/** The state of each step that the components know. One that is new there fails the type check until it is here. */
export const HOME_STEPS = {
  ready: ["empty", "chosen", "out of coins", "coin dialog"],
  checking: ["checking"],
  warned: ["warned"],
  error: ["photo refused", "drawing failed"],
  unconfirmed: ["payment open"],
  drawing: ["making", "making on its page"],
  done: ["finished", "somebody else's"],
} satisfies Record<State["step"], Name[]>;
export const SIGN_IN_STEPS = { start: ["sign in"], typing: ["typing"], sending: ["sending"], sent: ["link sent"] } satisfies Record<SignInStep, Name[]>;

/** Pages that aren't for visitors. */
export const LEFT_OUT = ["/match", "/counts", "/cleanup", "/screens"];

/** Pages that lead only to these, and are reached from them. */
export const APART: Record<string, { pages: string[]; why: string }> = {
  "/account/deleted": { pages: ["/account", "/", "/sign-in"], why: "there is no account any more" },
  "/sign-in/link": { pages: ["/", SPRITE, "/coins", "/account", "/sign-in", "/privacy", "/terms", "/pricing"], why: "an email leads there, and from there it goes to the page that asked for the sign-in" },
  "/pricing": { pages: ["/", "/coins", "/account", "/sign-in", "/sign-in/link"], why: "only the screen of somebody who is out of coins and the page of packs link to it" },
};

export const MOTIONS = {
  title: { does: "The old sign or title goes up behind the machine's upper edge, and the new one comes down from there.", file: "hand-over.ts" },
  turn: { does: "The sign turns over to its new words.", file: "sign.ts" },
  merge: { does: "On a phone the sign goes into the screen of a finished sprite, and comes out of it again.", file: "sign.ts" },
  flip: { does: "Tiles flip away one after another, and the next ones flip in.", file: "flip.ts" },
  chest: { does: "The chest and its words grow where they stand once the tiles have gone, or shrink away before the tiles come.", file: "buy.tsx" },
  slide: { does: "Keys and controls slide out to one side, cut off 8 px inside the machine's border, and the next ones slide in.", file: "hand-over.ts" },
  controls: { does: "The controls of a finished sprite and its keys come in from past both ends, and go out there again.", file: "entrance.tsx" },
  swap: { does: "One set of keys goes out to the left as the other comes in from the right, and so do the email field and the words after it.", file: "swap.tsx" },
  rise: { does: "The page of text comes up from the machine's lower edge, or goes down behind it.", file: "hand-over.ts" },
  body: { does: "The machine goes from its old place and size to the new one. The site's name and the box keep their distance to it.", file: "hand-over.ts" },
  split: { does: "The second machine comes out sideways from behind the first one, or goes back there. Where it stands under that, it comes up from below the window.", file: "hand-over.ts" },
  board: { does: "The sign over both machines comes up from behind their upper edge, or goes down there.", file: "hand-over.ts" },
  grow: { does: "The machine gets taller or shorter with its screen, on one page.", file: "reshape.ts" },
  pill: { does: "The pill grows or shrinks where it stands, or changes its words.", file: "pill.tsx" },
  box: { does: "The box closes until it has shrunk away, or opens.", file: "hand-over.ts" },
  shut: { does: "On the home page the box closes as a drawing starts, and opens once the machine has come back.", file: "under.ts" },
  tuck: { does: "The words on the grass come down from behind the machine's lower edge, or go up there.", file: "under.ts" },
  push: { does: "The machine pushes the box out of the window, or lets it in again.", file: "hand-over.ts" },
  travel: { does: "The sprite goes from its tile in the box to its place on the picture, or back.", file: "travel.ts" },
  fall: { does: "The new sprite falls into its box and travels to its place on the picture.", file: "entrance.tsx" },
  photo: { does: "The photo grows into its spot, also over another photo, or the picture shrinks into it.", file: "back.ts" },
  coin: { does: "The coin goes into its slot, or comes back out when nothing was taken.", file: "slot.tsx" },
  keys: { does: "The key and the coin slot flip away, and their room goes to the photo. Without a sprite they come back round.", file: "input.tsx" },
  scan: { does: "A light goes up and down the photo, and off its edge at the end.", file: "chosen.tsx" },
  dialog: { does: "The dialog comes up from the window's lower edge and goes back down there. The dark behind it fades in and out where it is.", file: "coin-dialog.tsx" },
  strip: { does: "The strip with a warning or a problem unfolds, or folds shut.", file: "strip.tsx" },
  words: { does: "A key's words change at once, or roll over.", file: "input.tsx" },
  fold: { does: "The email field unfolds, and what is under it moves along.", file: "../sign-in/sign-in-form.tsx" },
} satisfies Record<string, { does: string; file: string }>;
export type Motion = keyof typeof MOTIONS;

export type Way = {
  from: readonly Name[];
  to: readonly Name[];
  by: string;
  motions: readonly [Motion, ...Motion[]];
  /** What leads back. It is the same way backwards. The browser's Back and Forward do so between any two pages. */
  back?: string;
};

/** The home page with the box in view. A drawing hides it. */
const AT_HOME = ["empty", "chosen", "checking", "warned", "photo refused", "drawing failed", "payment open", "out of coins"] as const;
const ANY_HOME = [...AT_HOME, "making"] as const;
/** What is there again on the way back to it, which loads it anew: a chosen photo, but not what was said of it. */
const HOME_AGAIN = ["empty", "chosen"] as const;
const COINS = ["packs", "paid"] as const;
const SPRITES = ["making on its page", "finished", "somebody else's", "gone"] as const;
const TEXT = ["privacy", "terms"] as const;
const SIGNING_IN = ["sign in", "typing", "sending", "link sent"] as const;
const BACK = "Back, on the machine or in the browser";
const BROWSER = "the browser's Back";

export const WAYS: Way[] = [
  // Inside the home page.
  { from: ["empty", "photo refused"], to: ["chosen"], by: "a photo is chosen", motions: ["photo", "strip", "words", "pill"] },
  { from: ["warned", "drawing failed"], to: ["chosen"], by: "Change, or another photo dropped on the page", motions: ["photo", "strip", "words", "pill"] },
  { from: ["empty", "chosen", "warned", "drawing failed", "payment open"], to: ["photo refused"], by: "a file that is too large or no photo", motions: ["photo", "strip", "words", "pill"] },
  { from: ["photo refused"], to: ["payment open"], by: "a good photo while a payment is still waited for", motions: ["photo", "strip", "words", "pill"] },
  { from: ["chosen", "warned", "drawing failed"], to: ["checking"], by: "Make my sprite, or Continue anyway", motions: ["words", "strip", "pill", "coin", "turn", "flip", "keys", "grow", "shut"] },
  { from: ["checking"], to: ["warned", "photo refused", "drawing failed"], by: "the check's answer", motions: ["strip", "words", "pill", "coin", "turn", "flip", "keys", "grow", "shut"] },
  { from: ["empty", "chosen", "warned", "photo refused", "drawing failed", "payment open"], to: ["out of coins"], by: "the key or the coin slot, with no coins left", motions: ["flip", "chest", "turn", "swap", "strip", "pill"], back: "Back, or coins that come" },
  { from: ["empty", "chosen", "warned", "photo refused", "drawing failed", "payment open"], to: ["coin dialog"], by: "the coin slot, with coins left", motions: ["dialog"], back: "Close, Escape or a press beside the dialog" },
  { from: ["coin dialog"], to: ["photo refused"], by: "a pack, with a photo that can't be read", motions: ["dialog", "photo", "strip", "words", "pill"] },
  { from: ["checking"], to: ["out of coins"], by: "the free sprite turns out to be used", motions: ["coin", "keys", "grow", "shut", "flip", "chest", "turn", "swap", "pill"] },
  { from: ["out of coins"], to: ["photo refused"], by: "a pack, with a photo that can't be read", motions: ["chest", "flip", "turn", "swap", "strip", "pill"] },
  { from: ["checking"], to: ["making"], by: "the drawing starts, while the machine is on its way", motions: ["coin", "turn", "flip", "keys", "grow", "shut", "scan"] },
  { from: ["making"], to: ["finished"], by: "the sprite is there", motions: ["scan", "fall", "controls", "grow", "pill", "merge", "tuck"] },
  { from: ["making"], to: ["drawing failed"], by: "there is no sprite", motions: ["scan", "grow", "keys", "coin", "flip", "turn", "strip", "shut", "pill"] },
  { from: ["finished"], to: ["empty"], by: "New photo", motions: ["controls", "tuck", "flip", "photo", "grow", "merge", "pill", "shut"] },
  { from: ["finished"], to: ["chosen", "photo refused"], by: "a file dropped on the page. The machine goes back as after New photo, and then takes the file", motions: ["controls", "tuck", "flip", "photo", "grow", "merge", "strip", "pill", "shut"] },
  { from: ["payment open"], to: ["empty", "chosen"], by: "the payment is confirmed, or half an hour is over", motions: ["strip", "words"] },
  { from: ["chosen", "warned", "photo refused", "drawing failed"], to: ["empty"], by: "Sign out", motions: ["photo", "strip", "words", "pill"] },

  // Inside a sprite's page.
  { from: ["making on its page"], to: ["finished"], by: "the sprite is there", motions: ["fall", "controls", "grow", "merge", "pill", "tuck"] },
  { from: ["making on its page"], to: ["somebody else's"], by: "the sprite is there", motions: ["fall", "controls", "grow", "merge", "tuck"] },
  { from: ["making on its page"], to: ["gone"], by: "somebody else's drawing ends without a sprite", motions: ["flip", "turn", "slide", "pill", "body"] },
  { from: ["finished"], to: ["gone"], by: "Delete", motions: ["controls", "tuck", "flip", "turn", "title", "slide", "pill", "body"] },
  { from: ["finished"], to: ["somebody else's"], by: "Sign out", motions: ["pill"] },

  // From the home page and the coins page to a sprite.
  { from: [...AT_HOME, ...COINS], to: ["finished"], by: "a sprite in the box", motions: ["travel", "box", "flip", "title", "slide", "pill", "body"], back: BACK },
  { from: [...AT_HOME, ...COINS], to: ["making on its page"], by: "a sprite in the box that is still made", motions: ["box", "flip", "title", "slide", "pill", "body"], back: BACK },
  { from: [...AT_HOME, ...COINS], to: ["gone"], by: "a sprite in the box that was deleted elsewhere", motions: ["box", "flip", "title", "slide", "pill", "body"], back: BROWSER },
  { from: SPRITES, to: HOME_AGAIN, by: "New photo, Make your own, Make a sprite or the site's name", motions: ["box", "slide", "title", "flip", "pill", "body"], back: BROWSER },
  { from: ["making on its page"], to: ["drawing failed"], by: "there is no sprite", motions: ["box", "grow", "keys", "flip", "turn", "strip", "pill"] },

  // To the coins and back.
  { from: ANY_HOME, to: ["packs"], by: "Buy more coins in the menu", motions: ["flip", "chest", "turn", "swap", "box", "pill", "body"], back: BACK },
  { from: ["packs"], to: HOME_AGAIN, by: "the site's name", motions: ["chest", "flip", "turn", "swap", "pill", "body"], back: BROWSER },
  { from: ["paid"], to: ["empty"], by: "Back to home, or the coin slot", motions: ["chest", "flip", "turn", "swap", "pill", "body"], back: BROWSER },
  { from: [...SPRITES, "account"], to: ["packs"], by: "Buy more coins", motions: ["box", "slide", "title", "flip", "pill", "body"], back: BACK },

  // Signing in.
  { from: [...ANY_HOME, ...COINS], to: ["sign in"], by: "Sign in", motions: ["box", "flip", "title", "slide", "pill", "body"], back: BACK },
  { from: [...SPRITES, ...TEXT], to: ["sign in"], by: "Sign in", motions: ["slide", "rise", "title", "pill", "body"], back: BACK },
  { from: ["pricing"], to: ["sign in"], by: "Sign in", motions: ["slide", "rise", "title", "pill", "body", "split", "board"], back: BACK },
  { from: ["sign in"], to: ["typing"], by: "Sign in with your email", motions: ["fold", "words"] },
  { from: ["typing"], to: ["sending"], by: "Email me a link", motions: ["words"] },
  { from: ["sending"], to: ["link sent"], by: "the email is on its way", motions: ["swap", "words", "title"] },
  { from: ["sending"], to: ["typing"], by: "the email couldn't be sent", motions: ["strip", "words"] },
  { from: ["link sent"], to: ["typing"], by: "Use a different email", motions: ["swap", "words", "title"] },
  { from: ["typing", "sending", "link sent"], to: [...HOME_AGAIN, "packs"], by: BACK, motions: ["slide", "title", "box", "flip", "pill", "body"] },
  { from: ["typing", "sending", "link sent"], to: [...SPRITES, ...TEXT], by: BACK, motions: ["slide", "title", "rise", "pill", "body"] },
  { from: ["typing", "sending", "link sent"], to: ["pricing"], by: BACK, motions: ["slide", "title", "rise", "pill", "body", "split", "board"] },
  { from: SIGNING_IN, to: HOME_AGAIN, by: "the site's name", motions: ["slide", "title", "box", "flip", "pill", "body"], back: BROWSER },
  { from: ["link opened"], to: ["empty"], by: "the site's name", motions: ["slide", "title", "box", "flip", "body"], back: BROWSER },
  { from: ["link opened"], to: ["empty", "packs"], by: "Sign in", motions: ["slide", "title", "box", "flip", "pill", "body"] },
  { from: ["link opened"], to: [...SPRITES, "account", ...TEXT], by: "Sign in, when it was asked for there", motions: ["slide", "title", "rise", "pill", "body"] },
  { from: ["link opened"], to: ["pricing"], by: "Sign in, when it was asked for there", motions: ["slide", "title", "rise", "pill", "body", "split", "board"] },
  { from: ["link opened"], to: ["typing"], by: "Sign in, with a link that was used or is too old", motions: ["slide", "title", "strip", "pill", "body"] },
  { from: ["account"], to: ["sign in"], by: "Sign out", motions: ["slide", "title", "pill", "body"] },

  // The account.
  { from: [...ANY_HOME, ...COINS], to: ["account"], by: "the address in the menu", motions: ["box", "flip", "title", "slide", "pill", "body"], back: BACK },
  { from: [...SPRITES, ...TEXT], to: ["account"], by: "the address in the menu", motions: ["slide", "rise", "title", "pill", "body"], back: BACK },
  { from: ["pricing"], to: ["account"], by: "the address in the menu", motions: ["slide", "rise", "title", "pill", "body", "split", "board"], back: BACK },
  { from: ["account"], to: ["deleted"], by: "Delete your account", motions: ["slide", "title", "pill", "body"] },
  { from: ["account"], to: HOME_AGAIN, by: "the site's name", motions: ["slide", "title", "box", "flip", "pill", "body"], back: BROWSER },
  { from: ["deleted"], to: ["empty"], by: "Make a sprite, or the site's name", motions: ["slide", "title", "box", "flip", "body"], back: BROWSER },
  { from: ["deleted"], to: ["sign in"], by: BROWSER, motions: ["slide", "title", "pill", "body"] },

  // The pages of text lie over the page that led there, which stays as it is.
  { from: [...ANY_HOME, ...COINS], to: TEXT, by: "Privacy or Terms in the corner", motions: ["push", "flip", "slide", "title", "rise", "pill", "body"], back: BACK },
  { from: ["making on its page", "finished", "somebody else's"], to: TEXT, by: "Privacy or Terms in the corner", motions: ["slide", "title", "rise", "pill", "body"], back: BACK },
  { from: ["privacy"], to: ["terms"], by: "a link in the text", motions: ["rise", "title", "body"], back: BACK },
  { from: ["terms"], to: ["privacy"], by: "a link in the text", motions: ["rise", "title", "body"], back: BACK },
  { from: ["out of coins", ...COINS], to: ["pricing"], by: "How to use coins", motions: ["push", "chest", "slide", "title", "rise", "pill", "body", "split", "board"], back: BACK },
  { from: TEXT, to: ANY_HOME, by: "the site's name, or Make a sprite in the text", motions: ["push", "rise", "title", "flip", "pill", "body"], back: BROWSER },
  { from: ["pricing"], to: ANY_HOME, by: "the site's name, or Claim my free sprite", motions: ["push", "rise", "title", "flip", "pill", "body", "split", "board"], back: BROWSER },
  { from: TEXT, to: ["packs"], by: "Buy more coins in the menu", motions: ["push", "rise", "title", "flip", "pill", "body"], back: BACK },
  { from: ["pricing"], to: ["packs"], by: "Buy more coins in the menu", motions: ["push", "rise", "title", "flip", "pill", "body", "split", "board"], back: BACK },
];

const list = (names: readonly string[]) => names.join(", ");
const row = (cells: (string | undefined)[]) => `| ${cells.map((cell) => cell ?? "").join(" | ")} |`;
const table = (head: string[], rows: (string | undefined)[][]) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");

/** docs/ways.md. */
export const doc = () => `# States and ways of the machine

Made from \`app/machine/states.ts\`. Change that file, then run \`npx vitest run app/machine/states.test.ts -u\`.

Every page for visitors shows one machine. These are the states it can stand in, and every way between two of them.

## States

${table(
  ["State", "Page", "Sign or title", "Screen", "Keys", "Pill", "Width", "Box"],
  (Object.keys(STATES) as Name[]).map((name) => {
    const { pages, sign, title, screen, keys, pill, narrow, box } = shows(name);
    return [name, pages.map((page) => `\`${page}\``).join(", "), sign ? `Sign: ${sign}` : `Title: ${title}`, screen, keys, pill, narrow ? "narrow" : "wide", box ? "yes" : undefined];
  }),
)}

## Motions

Somebody who asked for less motion sees the new state at once. After a phone's swipe back, which the browser shows itself, nothing moves a second time.

${table(["Motion", "What it does", "File in `app/machine`"], Object.entries(MOTIONS).map(([name, { does, file }]) => [name, does, `\`${file}\``]))}

## Ways

A way with something in the last column runs backwards from there. The browser's Forward runs it again.

${table(["From", "To", "By", "Motions", "Back by"], WAYS.map(({ from, to, by, motions, back }) => [list(from), list(to), by, list(motions), back]))}

The home page and the coins page stay as they are under a page of text. The way back from any other page loads them anew: a chosen photo is there again, but not what was said of it, and the packs instead of the thanks. A drawing goes on, and is found on its own page.\n\nA reload, the payment page, Google and an emailed link load the page anew, so nothing moves there.
${Object.entries(APART).map(([page, { pages, why }]) => `\`${page}\` has ways only to and from ${pages.map((one) => `\`${one}\``).join(", ")}: ${why}.`).join("\n")}
`;
