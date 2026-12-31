// The check of a visitor's photo: from the answer they already have, or a new one within the limits.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { wordsHash } from "./check-questions";
import { creditBalance } from "./credits";
import { groupsOn } from "./groups";
import { type Limit, take, waitFor } from "./match-store";
import { askedNow, checkPhoto, FLAWS, type Flaw, type People, REFUSALS, type Verdict } from "./photo-check";

const HOUR = 1;
const DAY = 24;
const perBrowser = (hour: number, day: number): Limit[] => [{ name: "check-browser-hour", most: hour, hours: HOUR }, { name: "check-browser-day", most: day, hours: DAY }];
export const PER_BROWSER = perBrowser(10, 30);
/** For a member or a guest with an unspent credit. It has the names of the limits above, so checks from before the sign-in or the purchase count too. */
export const PER_BROWSER_WITH_CREDIT = perBrowser(30, 90);
// A cookie is easy to clear, so the address counts too. More than for a browser without credits, because people share one.
export const PER_ADDRESS: Limit[] = [{ name: "check-address-hour", most: 30, hours: HOUR }, { name: "check-address-day", most: 90, hours: DAY }];
/** Checks a day for the whole site, unless DAILY_CHECKS says otherwise. */
export const MOST_CHECKS = 40_000;
/** The share of those that visitors without a credit can use. The rest is kept for the others, so nobody who paid is turned away because somebody used up the free ones. */
export const FREE_SHARE = 0.9;
/** The last one taken, so that a visitor over their own limit uses up nobody else's checks. A setting that isn't a number lets none through. */
const inTotal = (hasCredit: boolean): Limit => {
  const most = Math.floor(Number(process.env.DAILY_CHECKS || MOST_CHECKS)) || 0;
  return { name: "check-site", most: hasCredit ? most : Math.ceil(FREE_SHARE * most), hours: DAY }; // one count for both, so together they stay within it
};

/** `holders` are those whose credits the visitor can spend: a member, a guest's key, both or nobody. */
type Visitor = { browser: string; address: string; holders: string[] };
type Checked = { verdict: Verdict; checked: string } | { wait?: number };

/**
 * `known` is what the browser sent along as the answer it got for this photo. `print` is the photo's fingerprint, which
 * covers the visitor, so an answer counts for one photo in one browser. At a limit there is no verdict, and `wait` says how
 * many seconds it lasts, unless nobody knows. Throws when a service gives no answer.
 */
export async function photoVerdict(photo: Buffer, print: string, known: string | null, { browser, address, holders }: Visitor): Promise<Checked> {
  const before = known && opened(known, print);
  if (before) return { verdict: before, checked: known };

  const hasCredit = holders.length > 0 && (await creditBalance(...holders)) > 0;
  const site = inTotal(hasCredit);
  if (site.most < 1) return { wait: undefined }; // until the setting changes, so it uses up nobody's own limit

  const browserLimits = hasCredit ? PER_BROWSER_WITH_CREDIT : PER_BROWSER;
  // Counted before the calls, never after (ADR 0003). A check that then fails still counts, because it can have cost something.
  for (const [limits, who] of [[browserLimits, browser], [PER_ADDRESS, address], [[site], undefined]] as const)
    for (const limit of limits)
      if (!(await take(limit, who))) return { wait: await waitFor(limit, who) };

  const verdict = fakeVerdict() ?? (await checkPhoto(photo));
  console.log(`check: ${"refused" in verdict ? "refused" : verdict.flaws.length ? "warned" : "fine"}`); // not why, nor how many people: the host's own log has the address beside it
  return { verdict, checked: sealed(verdict, print) };
}

/** On a dev server with the fake generator nothing is asked. CHECK_FAKE is what is found: a refusal, or flaws and a number of people with commas between. */
function fakeVerdict(): Verdict | undefined {
  if (process.env.NODE_ENV === "production" || !process.env.SPRITE_FAKE) return undefined;
  const found = (process.env.CHECK_FAKE ?? "").split(",");
  const refused = REFUSALS.find((name) => name === found[0]);
  if (refused) return { refused };
  const people = (["2", "3", "4", "more"] satisfies People[]).find((count) => found.includes(count)) ?? (found.includes("several-people") ? "2" : "1");
  const flaws = (Object.keys(FLAWS) as Flaw[]).filter((flaw) => found.includes(flaw) || (flaw === "several-people" && people !== "1"));
  return { people, flaws, person: people === "1" ? { top: 0, bottom: 1, left: 0.25, right: 0.75 } : { top: 0, bottom: 1, left: 0, right: 0.5 } };
}

const key = () => createHmac("sha256", process.env.PHOTO_FINGERPRINT_SECRET!).update("photo check").digest();

/** What a sealed answer is good for: a photo in a browser, the group sprites setting and the words of the questions. After a change of any, the photo is checked again. */
const goodFor = (print: string) => Buffer.from(`${print} ${groupsOn() ? "with groups" : "alone"} ${wordsHash(askedNow())}`);

/** Longer than any answer. All are filled up to it, because the length of a sealed one would give away which it is. */
const SEALED_LENGTH = 512;

/** The answer for the browser to keep, so that no table has to say what was found in whose photo. It can't be read there. */
function sealed(verdict: Verdict, print: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce).setAAD(goodFor(print));
  const text = Buffer.concat([cipher.update(JSON.stringify({ verdict, until: Date.now() + DAY * 3_600_000 }).padEnd(SEALED_LENGTH)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), text]).toString("base64url");
}

/** Undefined unless we gave this answer for this photo, under the setting and the questions as they are now, and within the last day. */
function opened(known: string, print: string): Verdict | undefined {
  const bytes = Buffer.from(known, "base64url");
  try {
    const cipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12), { authTagLength: 16 }).setAAD(goodFor(print)).setAuthTag(bytes.subarray(12, 28));
    const text = Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
    const { verdict, until } = JSON.parse(text.toString()) as { verdict: Verdict; until: number };
    return Date.now() < until ? verdict : undefined;
  } catch {
    return undefined; // cut short, changed, or not good for this
  }
}
