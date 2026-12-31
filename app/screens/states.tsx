import type { ReactNode } from "react";
import type { Account } from "../account";
import { CoinsView } from "../coins/coins-view";
import { PaidScreen } from "./paid-screen";
import { CountsView } from "../counts/counts-view";
import { AccountDeleted, AccountView } from "../account/account-view";
import { Lineup } from "../lineup/lineup";
import type { Attempt, Count } from "@/lib/attempts";
import type { Box } from "@/lib/jev";
import type { CreatureSource } from "@/lib/creatures";
import type { Pair } from "@/lib/pairs";
import type { SpriteError, Warning } from "@/lib/sprite-api";
import { Confirm } from "../sign-in/link/confirm";
import { signInProblem } from "../sign-in/problem";
import { SignInView } from "../sign-in/sign-in-view";
import { Drawing } from "../sprite/[run]/drawing";
import NoSprite from "../sprite/[run]/not-found";
import { SpriteView } from "../sprite/[run]/sprite-view";
import { Machine, type Sign } from "../machine/machine";
import type { Kept } from "../machine/box";
import { type Arranged, Output } from "../machine/output";
import { isStill } from "../machine/reshape";
import type { Checkout, State } from "../sprite-screen";
import { Unlock } from "../unlock";
import { BuddyScreen } from "./buddy-screen";
import { ChestScreen } from "./chest-screen";

/** No email goes out from here. An address that starts with "no" fails. */
const pretend = async (email: string) => {
  await new Promise((done) => setTimeout(done, 600));
  return email.startsWith("no") ? { error: { status: 500 } } : { error: null };
};

/** A photo with people low in it. */
export type Low = { photo: string; person: Box };

/** What the made-up states are made of. */
export type Sample = { pairs: Pair[]; sprite: string; scaled: string; /** For the box on the home page, twelve, the newest first. */ list: string[]; low: Low; creatures: CreatureSource };

/** One state of the site: the home page's own, or else another page, whose buttons work only when it is `live`. `left` is the count beside the coin, and `buying` opens it on the pack keys. */
export type Screen = { id: string; name: string } & (
  | { page: (sample: Sample) => ReactNode; live?: boolean }
  | { state: (sample: Sample) => State; photo?: boolean | "low"; account?: Account; usesCredit?: boolean; next?: string; left?: number; sign?: Sign; groups?: boolean; buying?: boolean; checkout?: Checkout; arranged?: Arranged; sprites?: (sample: Sample) => Kept[] }
);

const EMAIL = "ada@example.com";
const member = (credits: number): Account => ({ email: EMAIL, credits, canBuy: true });
const guest: Account = "guest";
const RUN = "00000000-0000-4000-8000-000000000000";
const UNTIL = "January 26, 2027";

const ready = (): State => ({ step: "ready" });
/** The sprite starts by itself, but not with reduced motion: `npm run screens` takes its pictures so, and would catch any moment of it. */
const paid = (): State => ({ step: "ready", added: 30, starts: typeof window !== "undefined" && !isStill() });
const drawing = (): State => ({ step: "drawing", chosen: true });
const done = ({ sprite, scaled }: Pick<Sample, "sprite" | "scaled">): State => ({ step: "done", run: RUN, sprite, scaled, chosen: true, saved: false });
const problem = (error: SpriteError, creditBack?: boolean) => (): State => ({ step: "error", error, creditBack });
const warned = (warning: Warning) => (): State => ({ step: "warned", warning });

/** In minutes, one for each way to say it. */
const AGES = [0, 12, 3 * 60, 20 * 60, ...[1, 2, 4, 7, 11, 16, 23, 29].map((days) => days * 24 * 60)];
/** So many finished sprites for the box on the home page. */
const kept = (many: number, newest = 0) => ({ list }: Sample): Kept[] => list.slice(0, many).map((sprite, i) => ({ run: `made-${i}`, sprite, minutes: AGES[newest + i] }));
const making: Kept = { run: "being-made", minutes: 0 };

const count = (stage: Count["stage"], detail: string, ever: number, more: Partial<Count> = {}): Count => ({ stage, detail, photo: null, pack: null, guest: null, wait: null, week: Math.round(ever / 9), month: Math.round(ever / 3), ever, ...more });
const COUNTS: Count[] = [
  count("start", "make key", 1240, { photo: true }),
  count("start", "coin slot", 310, { photo: false }),
  count("start", "again", 45, { photo: true }),
  count("start", "coins page", 160),
  count("start", "account", 12),
  count("pack", "", 420, { pack: 10, guest: true }),
  count("pack", "", 230, { pack: 30, guest: false }),
  count("pack", "", 60, { pack: 100, guest: true }),
  count("checkout", "opened", 690),
  count("checkout", "failed", 20),
  count("back", "paid", 380),
  count("back", "cancelled", 240),
  count("unconfirmed", "", 15),
  count("confirmed", "", 350, { wait: "at once" }),
  count("confirmed", "", 25, { wait: "within a minute" }),
  count("confirmed", "", 5, { wait: "later" }),
  count("sprite", "made", 290),
  count("sprite", "failed", 8),
  count("sprite", "refused", 4),
  count("sign-in", "", 90),
];
const step = (stage: Count["stage"], detail: string, seconds: number, more: Partial<Attempt["steps"][number]> = {}) => ({ stage, detail, photo: null, pack: null, guest: null, seconds, ...more });
const ATTEMPTS: Attempt[] = [
  {
    began: "2026-12-29 09:41",
    steps: [step("start", "make key", 0, { photo: true }), step("pack", "", 6, { pack: 30, guest: true }), step("checkout", "opened", 7), step("back", "paid", 95), step("confirmed", "", 95), step("sprite", "made", 140), step("sign-in", "", 300)],
  },
  { began: "2026-12-28 22:05", steps: [step("start", "coins page", 0), step("pack", "", 0, { pack: 100, guest: false }), step("checkout", "opened", 1), step("back", "cancelled", 1210)] },
];

const BUDDY = { id: "1", name: "mossy pebble" };
const SIX = [BUDDY, { id: "4", name: "sunny acorn" }, { id: "7", name: "tiny noodle" }, { id: "25", name: "stormy button" }, { id: "143", name: "sleepy teacup" }, { id: "6", name: "mossy biscuit", other: true }];
/** Answers with nothing, at once. */
const UNREACHABLE: CreatureSource = { list: "data:,", pictures: "" };

export const GROUPS: { name: string; screens: Screen[] }[] = [
  {
    name: "Home",
    screens: [
      { id: "empty", name: "Empty", state: ready, account: guest, left: 1 },
      { id: "box-one", name: "Your sprites, one", state: ready, account: guest, left: 0, sprites: kept(1) },
      { id: "box-making", name: "Your sprites, one and one being made", state: ready, account: member(7), left: 7, usesCredit: true, sprites: (sample) => [making, ...kept(1, 2)(sample)] },
      { id: "box-many", name: "Your sprites, twelve", state: ready, account: member(7), left: 7, usesCredit: true, sprites: kept(12) },
      { id: "chosen", name: "Photo chosen", state: ready, account: guest, photo: true, left: 1 },
      { id: "chosen-fails", name: "Photo chosen, the drawing will fail", state: ready, account: guest, photo: true, left: 1, next: "failed" },
      { id: "empty-none", name: "Empty, none left, guest", state: ready, account: guest, left: 0 },
      { id: "chosen-none", name: "Photo chosen, none left, guest", state: ready, account: guest, photo: true, left: 0, next: "free-used" },
      { id: "empty-unknown", name: "Empty, the database doesn't answer", state: ready, account: guest },
      { id: "overworld", name: "Empty, the overworld sign", state: ready, account: guest, left: 1, sign: "overworld" },
      { id: "checking", name: "The photo is looked at", state: () => ({ step: "checking" }), account: guest, photo: true, left: 1 },
      { id: "waiting", name: "Waiting", state: drawing, account: guest, photo: true, left: 1 },
      { id: "waiting-reload", name: "Waiting, after a reload", state: drawing, account: guest },
      { id: "waiting-earlier", name: "Waiting for an earlier one", state: () => ({ step: "drawing", run: RUN, chosen: false }), account: guest, photo: true },
      { id: "done-earlier", name: "Done, an earlier one", state: (sample) => ({ ...done(sample), chosen: false }) as State, account: guest, photo: true },
      { id: "failed-earlier", name: "An earlier one failed", state: () => ({ step: "ready", earlierFailed: true }), account: guest, photo: true },
      { id: "done-missing", name: "Done, the sprite didn't load", state: () => done({ sprite: "/not-there.png", scaled: "/not-there.png" }), account: guest, photo: true },
      { id: "done", name: "Done", state: done, account: guest, photo: true },
      { id: "done-wide", name: "Done, moved and then wide", state: done, account: guest, photo: true, arranged: { buddies: [], moved: { 0: { x: 0.5, y: 0.6, times: 10 } }, to: "wide" } },
      { id: "done-low", name: "Done, people low in the photo", state: (sample) => ({ ...done(sample), person: sample.low.person }) as State, account: guest, photo: "low" },
      { id: "done-reload", name: "Done, after a reload", state: done, account: guest },
      { id: "done-before", name: "Done, same photo again", state: (sample) => ({ ...done(sample), saved: true }) as State, account: guest, photo: true },
      // `data-held` tells scripts/screens.ts not to wait for the files. The sprite is an example's, so that it doesn't count as the visitor's.
      {
        id: "done-held",
        name: "Done, its pictures never arrive",
        page: ({ pairs, low }) => (
          <div data-held style={{ display: "contents" }}>
            <Machine face="output" account={guest}>
              <Output sprite={pairs[0]?.sprite ?? ""} photo={low.photo} run={RUN} onNew={() => {}} held />
            </Machine>
          </div>
        ),
      },
    ],
  },
  {
    name: "Buddy",
    screens: [
      { id: "done-buddy", name: "Done, with a buddy", state: done, account: guest, photo: true, arranged: { buddies: [BUDDY], moved: { 0: { x: 0.38, y: 0.62, times: 10 }, 1: { x: 0.56, y: 0.73, times: 10 } } } },
      { id: "done-buddy-uneven", name: "Done, with a buddy of other pixels", state: done, account: guest, photo: true, arranged: { buddies: [BUDDY], moved: { 0: { x: 0.35, y: 0.62, times: 8 }, 1: { x: 0.6, y: 0.68, times: 14 } } } },
      { id: "done-buddy-apart", name: "Done, with a buddy apart", state: done, account: guest, photo: true, arranged: { buddies: [BUDDY], moved: { 0: { x: 0.25, y: 0.66, times: 8 }, 1: { x: 0.76, y: 0.75, times: 8 } } } },
      { id: "done-buddies-three", name: "Done, with three buddies", state: done, account: guest, photo: true, arranged: { buddies: SIX.slice(0, 3) } },
      { id: "done-buddies-wide", name: "Done, with three buddies, moved and then wide", state: done, account: guest, photo: true, arranged: { buddies: SIX.slice(0, 3), moved: { 0: { x: 0.5, y: 0.6, times: 10 } }, to: "wide" } },
      { id: "done-buddies-six", name: "Done, with six buddies", state: done, account: guest, photo: true, arranged: { buddies: SIX } },
      { id: "buddy", name: "No buddy yet", page: ({ creatures }) => <BuddyScreen key="none" source={creatures} />, live: true },
      { id: "buddy-list", name: "The list", page: ({ creatures }) => <BuddyScreen key="list" source={creatures} open="" />, live: true },
      { id: "buddy-search", name: "The list, after a search", page: ({ creatures }) => <BuddyScreen key="search" source={creatures} open="ar" />, live: true },
      { id: "buddy-no-match", name: "The list, no match", page: ({ creatures }) => <BuddyScreen key="no-match" source={creatures} open="zzz" />, live: true },
      { id: "buddy-unreachable", name: "The list, the collection can't be reached", page: () => <BuddyScreen key="unreachable" source={UNREACHABLE} open="" />, live: true },
      { id: "buddy-three", name: "Three buddies", page: ({ creatures }) => <BuddyScreen key="three" source={creatures} first={SIX.slice(0, 3)} />, live: true },
      { id: "buddy-six", name: "Six buddies", page: ({ creatures }) => <BuddyScreen key="six" source={creatures} first={SIX} />, live: true },
      { id: "buddy-sheet", name: "The list, with three buddies", page: ({ creatures }) => <BuddyScreen key="sheet" source={creatures} first={SIX.slice(0, 3)} open="" />, live: true },
      { id: "buddy-full", name: "The list, with six buddies", page: ({ creatures }) => <BuddyScreen key="full" source={creatures} first={SIX} open="" />, live: true },
    ],
  },
  {
    name: "Coins",
    screens: [
      { id: "out-chosen", name: "Out of coins, photo chosen", state: ready, account: guest, photo: true, left: 0, buying: true },
      { id: "out", name: "Out of coins, no photo", state: ready, account: guest, left: 0, buying: true },
      { id: "out-member", name: "Out of coins, member", state: ready, account: member(0), photo: true, left: 0, buying: true },
      { id: "out-opening", name: "Out of coins, the checkout opens", state: ready, account: guest, photo: true, left: 0, buying: true, checkout: { opening: 30 } },
      { id: "out-failed", name: "Out of coins, the checkout didn't open", state: ready, account: guest, photo: true, left: 0, buying: true, checkout: { failed: true } },
      { id: "unconfirmed", name: "Back from paying, not confirmed yet", state: () => ({ step: "unconfirmed" }), account: guest, photo: true, left: 0 },
      { id: "bought-chosen", name: "Back from paying, the sprite starts", state: paid, account: guest, photo: true, usesCredit: true, left: 30, next: "guest-done" },
      { id: "bought-fails", name: "Back from paying, the drawing will fail", state: paid, account: guest, photo: true, usesCredit: true, left: 30, next: "bought-failed" },
      { id: "bought-failed", name: "Paid, and the drawing failed", state: problem("failed", true), account: guest, photo: true, usesCredit: true, left: 30, next: "guest-done" },
      { id: "bought-refused", name: "Paid, and the photo is turned down", state: problem("refused"), account: guest, photo: true, usesCredit: true, left: 30 },
      { id: "guest-done", name: "Paid, done", state: done, account: guest, photo: true, usesCredit: true, left: 29 },
      { id: "free-used", name: "Guest, free sprite used", state: problem("free-used"), account: guest, photo: true, left: 0 },
      { id: "no-credits", name: "Member, no coins", state: problem("free-used"), account: member(0), photo: true, left: 0 },
      { id: "bought", name: "Back from paying", state: () => ({ step: "ready", added: 10 }), account: member(10), usesCredit: true, left: 10 },
      { id: "guest-coins", name: "Guest with coins, photo chosen", state: ready, account: guest, photo: true, usesCredit: true, left: 10 },
      { id: "member-chosen", name: "Member, photo chosen", state: ready, account: member(10), photo: true, usesCredit: true, left: 10, next: "member-done" },
      { id: "member-chosen-fails", name: "Member, photo chosen, the drawing will fail", state: ready, account: member(10), photo: true, usesCredit: true, left: 10, next: "failed-credit" },
      { id: "member-998", name: "Member, 998 left", state: ready, account: member(998), photo: true, usesCredit: true, left: 998, next: "member-done" },
      { id: "member-1010", name: "Member, 1010 left", state: ready, account: member(1010), photo: true, usesCredit: true, left: 1010, next: "member-done" },
      { id: "member-none", name: "Member, none left", state: ready, account: member(0), left: 0 },
      { id: "member-done", name: "Member, done", state: done, account: member(9), photo: true, usesCredit: true, next: "member-done" },
      { id: "cap", name: "Free sprites gone today, guest", state: problem("too-many"), account: guest, photo: true, left: 0 },
      { id: "cap-member", name: "Free sprites gone today, member", state: problem("too-many"), account: member(0), photo: true, left: 0 },
      { id: "coins", name: "Coins page, guest", page: () => <CoinsView key="guest" account={guest} left={0} checkout={{}} onPack={() => {}} />, live: true },
      { id: "coins-member", name: "Coins page, member", page: () => <CoinsView key="member" account={member(7)} left={7} checkout={{}} onPack={() => {}} />, live: true },
      { id: "coins-opening", name: "Coins page, the checkout opens", page: () => <CoinsView key="opening" account={guest} checkout={{ opening: 30 }} onPack={() => {}} /> },
      { id: "coins-failed", name: "Coins page, the checkout didn't open", page: () => <CoinsView key="failed" account={guest} checkout={{ failed: true }} onPack={() => {}} /> },
      { id: "coins-paid", name: "Coins page, the coins arrive", page: () => <PaidScreen key="paid" />, live: true },
      { id: "coins-added", name: "Coins page, back from paying", page: () => <CoinsView key="added" account={member(107)} left={107} checkout={{}} added={100} onPack={() => {}} />, live: true },
      { id: "coins-wait", name: "Coins page, not confirmed yet", page: () => <CoinsView key="wait" account={guest} checkout={{}} waits onPack={() => {}} /> },
      { id: "chest", name: "The chest", page: () => <ChestScreen key="full" />, live: true },
      { id: "chest-half", name: "The chest, half empty", page: () => <ChestScreen key="half" coins={12} />, live: true },
      { id: "chest-empty", name: "The chest, empty", page: () => <ChestScreen key="empty" coins={0} />, live: true },
    ],
  },
  {
    name: "Problems",
    screens: [
      { id: "warned-people", name: "Warning, several people", state: warned("several-people"), account: guest, photo: true, left: 1 },
      { id: "warned-people-groups", name: "Warning, several people, group sprites on", state: warned("several-people"), account: guest, photo: true, left: 1, groups: true },
      { id: "warned-whole", name: "Warning, not all in the photo", state: warned("not-whole"), account: guest, photo: true, left: 1 },
      { id: "warned-unclear", name: "Warning, hard to draw", state: warned("unclear"), account: guest, photo: true, left: 1 },
      { id: "photo-limit", name: "Photo limit", state: () => ({ step: "error", error: "photo-limit", wait: 700 }), account: guest, photo: true, left: 1 },
      { id: "unchecked", name: "The photo couldn't be looked at", state: problem("unchecked"), account: guest, photo: true, left: 1 },
      { id: "refused", name: "Photo turned down", state: problem("refused"), account: guest, photo: true, left: 1 },
      { id: "refused-groups", name: "Photo turned down, group sprites on", state: problem("refused"), account: guest, photo: true, left: 1, groups: true },
      { id: "failed", name: "Drawing failed", state: problem("failed"), account: guest, photo: true, left: 1 },
      { id: "failed-credit", name: "Drawing failed, coin back", state: problem("failed", true), account: member(10), photo: true, usesCredit: true, next: "member-done", left: 10 },
      { id: "failed-reload", name: "Drawing failed, after a reload", state: problem("failed"), account: guest, left: 1 },
      { id: "not-a-photo", name: "Not a photo", state: problem("not-a-photo"), account: guest, left: 1 },
      { id: "too-large", name: "Photo too large", state: problem("too-large"), account: guest, left: 1 },
      { id: "too-many-failed", name: "Too many failed today", state: problem("too-many-failed"), account: member(10), photo: true, usesCredit: true, left: 10 },
      { id: "locked", name: "Access ended", state: problem("locked"), photo: true },
    ],
  },
  {
    name: "Sign in",
    screens: [
      { id: "sign-in", name: "Sign in", live: true, page: () => <SignInView key="ready" open google back="/" problem={null} send={pretend} /> },
      { id: "sign-in-sent", name: "Link sent", live: true, page: () => <SignInView key="sent" open google back="/" problem={null} sent={EMAIL} send={pretend} /> },
      { id: "sign-in-problem", name: "Link expired", live: true, page: () => <SignInView key="problem" open google back="/" problem={signInProblem("link")} send={pretend} /> },
      { id: "sign-in-link", name: "Opened the link", page: () => <Confirm email={EMAIL} current={null} token="" next="/" /> },
    ],
  },
  {
    name: "Other pages",
    screens: [
      { id: "sprite", name: "Sprite page, its maker", page: (sample) => <SpriteView run={RUN} {...sample} until={UNTIL} mine account={guest} /> },
      { id: "sprite-other", name: "Sprite page, anybody else", page: (sample) => <SpriteView run={RUN} {...sample} until={UNTIL} mine={false} account={guest} /> },
      { id: "sprite-drawing", name: "Sprite page, still drawn", page: () => <Drawing /> },
      { id: "sprite-gone", name: "Sprite page, gone", page: () => <NoSprite /> },
      { id: "account", name: "Account", page: () => <AccountView email={EMAIL} credits={7} canBuy /> },
      { id: "account-empty", name: "Account, no coins", page: () => <AccountView email={EMAIL} credits={0} canBuy /> },
      { id: "account-deleted", name: "Account deleted", page: () => <AccountDeleted /> },
      { id: "counts", name: "Counts, for the owner", page: () => <CountsView counts={COUNTS} newest={ATTEMPTS} /> },
      { id: "counts-none", name: "Counts, no attempts yet", page: () => <CountsView counts={[]} newest={[]} /> },
      { id: "code", name: "Access code", page: ({ pairs }) => <Lineup pairs={pairs} you={{}} title="There's a spot for you"><Unlock /></Lineup> },
      { id: "unavailable", name: "Not open yet", page: ({ pairs }) => <Lineup pairs={pairs} you={{}} title="Sprites aren't available yet" /> },
    ],
  },
];

export const SCREENS = GROUPS.flatMap((group) => group.screens);

/** Whether the visitor's sprite is in this state, for scripts/screens.ts, which takes those with group sprites too. It asks the state itself, so a new one counts by itself. */
export function showsSprite(screen: Screen): boolean {
  let shows = false;
  const used = <T,>(value: T) => ((shows = true), value);
  const sample: Sample = { pairs: [], get sprite() { return used(""); }, get scaled() { return used(""); }, get list() { return used([]); }, low: { photo: "", person: { top: 0, bottom: 1, left: 0, right: 1 } }, creatures: UNREACHABLE };
  if ("page" in screen) screen.page(sample);
  else {
    screen.state(sample);
    screen.sprites?.(sample);
  }
  return shows;
}
