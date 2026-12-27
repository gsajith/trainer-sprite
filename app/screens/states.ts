// Every state of the screen, with placeholder words. The credit ones are for issues 11, 14, 15 and 16 to wire up.

/** `to` is the state a press leads to. "pick" opens the photo picker and "sprite" downloads the sprite. */
export type Action = { label: string; to: string };
export type Screen = {
  id: string;
  name: string;
  title: string;
  text?: string;
  photo?: boolean;
  sprite?: boolean;
  busy?: boolean;
  problem?: boolean;
  privacy?: boolean;
  code?: boolean;
  account?: string;
  primary?: Action;
  /** A second real choice, outlined. The look decides which of the two is filled. */
  second?: Action;
  also?: Action[];
};

const PICK: Action = { label: "Choose a photo", to: "pick" };
const OTHER: Action = { label: "Choose another photo", to: "pick" };
const DOWNLOAD: Action = { label: "Download", to: "sprite" };
const SMALL: Action = { label: "80 x 80", to: "sprite" };
const TODAY = "Today's site";
const CREDITS = "With credits";
const PROBLEMS = "Problems";

const EMPTY = { title: "There's a spot for you", privacy: true, primary: PICK };
const CHOSEN = { title: "Ready when you are", photo: true, privacy: true, also: [{ label: "Change photo", to: "pick" }] };
const WAITING = { title: "Someone new is coming", text: "About half a minute", busy: true };
const DONE = { title: "There you are", sprite: true };

export const GROUPS: { name: string; screens: Screen[] }[] = [
  {
    name: TODAY,
    screens: [
      { id: "empty", name: "Empty", ...EMPTY },
      { id: "chosen", name: "Photo chosen", ...CHOSEN, primary: { label: "Make my sprite", to: "waiting" } },
      { id: "waiting", name: "Waiting", ...WAITING, photo: true },
      { id: "waiting-reload", name: "Waiting, after a reload", ...WAITING },
      { id: "waiting-earlier", name: "Waiting for an earlier one", ...WAITING, text: "You started this one earlier, so it comes first" },
      { id: "done", name: "Done", ...DONE, photo: true, primary: DOWNLOAD, also: [SMALL, { label: "Draw again", to: "waiting" }, { label: "New photo", to: "pick" }] },
      { id: "done-reload", name: "Done, after a reload", ...DONE, primary: DOWNLOAD, also: [SMALL, { label: "New photo", to: "pick" }] },
      { id: "done-before", name: "Done, same photo again", ...DONE, title: "You made this one already", photo: true, primary: DOWNLOAD, also: [SMALL, { label: "Draw again", to: "waiting" }, { label: "New photo", to: "pick" }] },
    ],
  },
  {
    name: CREDITS,
    screens: [
      { id: "guest", name: "Guest, free sprite left", ...EMPTY, account: "Sign in" },
      { id: "guest-done", name: "Guest, free sprite done", ...DONE, photo: true, account: "Sign in", primary: DOWNLOAD, second: { label: "Make another, 1 credit", to: "guest-out" }, also: [SMALL] },
      { id: "guest-out", name: "Guest, free sprite used", title: "Ten more for $3", text: "Your free sprite is used", account: "Sign in", primary: { label: "Sign in to buy", to: "member" } },
      { id: "member", name: "Member with credits", ...EMPTY, account: "10 credits" },
      { id: "member-chosen", name: "Member, photo chosen", ...CHOSEN, account: "10 credits", primary: { label: "Make my sprite, 1 credit", to: "waiting" } },
      { id: "member-done", name: "Member, done", ...DONE, photo: true, account: "9 credits", primary: DOWNLOAD, second: { label: "Make another, 1 credit", to: "pick" }, also: [SMALL] },
      { id: "pack", name: "Member, no credits", title: "Ten more for $3", account: "0 credits", primary: { label: "Buy 10 credits, $3", to: "member" } },
      { id: "cap", name: "Free sprites gone today", title: "No free sprites left today", text: "More come tomorrow. Ten of your own cost $3.", account: "Sign in", primary: { label: "Sign in to buy", to: "member" } },
    ],
  },
  {
    name: PROBLEMS,
    screens: [
      { id: "no-person", name: "No person", title: "There's no one in that photo", photo: true, problem: true, primary: OTHER },
      { id: "several-people", name: "Several people", title: "One person at a time", text: "Choose a photo with one person, or crop this one", photo: true, problem: true, primary: OTHER },
      { id: "refused", name: "Photo turned down", title: "That photo was turned down", photo: true, problem: true, primary: OTHER },
      { id: "failed", name: "Drawing failed", title: "That didn't work", photo: true, problem: true, primary: { label: "Try again", to: "waiting" }, also: [{ label: "Change photo", to: "pick" }] },
      { id: "failed-reload", name: "Failed, after a reload", title: "That didn't work", problem: true, primary: PICK },
      { id: "not-a-photo", name: "Not a photo", title: "That file isn't a photo", text: "Try a JPEG or PNG", problem: true, primary: OTHER },
      { id: "too-large", name: "Photo too large", title: "That photo is too large", problem: true, primary: OTHER },
      { id: "too-many", name: "Limit for today", title: "That's all for today", text: "Come back tomorrow", problem: true },
      { id: "locked", name: "Access ended", title: "Your access has ended", text: "Enter the code again", problem: true, code: true },
      { id: "code", name: "Access code", title: "There's a spot for you", code: true },
      { id: "unavailable", name: "Not open yet", title: "Sprites aren't available yet" },
    ],
  },
];

export const SCREENS = GROUPS.flatMap((group) => group.screens);
