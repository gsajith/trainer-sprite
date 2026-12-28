// The check of a visitor's photo: from the answer they already have, or a new one within the limits.
import { createHmac, timingSafeEqual } from "node:crypto";
import { type Limit, take, waitFor } from "./match-store";
import { checkPhoto, type Verdict } from "./photo-check";
import type { Refusal, Warning } from "./sprite-api";

const HOUR = 1;
const DAY = 24;
const PER_BROWSER: Limit[] = [{ name: "check-browser-hour", most: 10, hours: HOUR }, { name: "check-browser-day", most: 30, hours: DAY }];
// A cookie is easy to clear, so the address counts too. More than for a browser, because people share one.
const PER_ADDRESS: Limit[] = [{ name: "check-address-hour", most: 30, hours: HOUR }, { name: "check-address-day", most: 90, hours: DAY }];
// The last one taken, so that a visitor over their own limit uses up nobody else's checks.
const IN_TOTAL: Limit = { name: "check-site", most: 500, hours: DAY };

/** The most a check can cost, in dollars: one call to Jev (docs/cost-log.md). The safety service is free. */
export const CHECK_COST = 0.00025;

type Visitor = { browser: string; address: string };
type Checked = { verdict: Verdict; checked: string } | { limit: "photo-limit" | "site-limit"; wait: number };

/**
 * `known` is what the browser sent along as the answer it got for this photo. `print` is the photo's fingerprint, which
 * covers the visitor, so an answer counts for one photo in one browser. Throws when a service gives no answer.
 */
export async function photoVerdict(photo: Buffer, print: string, known: string | null, { browser, address }: Visitor): Promise<Checked> {
  const before = known && opened(known, print);
  if (before) return { verdict: before, checked: known };

  // Counted before the calls, never after (ADR 0003). A check that then fails still counts, because it can have cost something.
  for (const [limits, who] of [[PER_BROWSER, browser], [PER_ADDRESS, address], [[IN_TOTAL], undefined]] as const)
    for (const limit of limits)
      if (!(await take(limit, who))) return { limit: who ? "photo-limit" : "site-limit", wait: await waitFor(limit, who) };

  const verdict = fakeVerdict() ?? (await checkPhoto(photo));
  console.log(`check: ${"refused" in verdict ? "refused" : verdict.warnings.length ? "warned" : "fine"}`); // not why: the host's own log has the address beside it
  return { verdict, checked: sealed(verdict, print) };
}

/** On a dev server with the fake generator nothing is asked. CHECK_FAKE is what is found: a refusal, or warnings with commas between. */
function fakeVerdict(): Verdict | undefined {
  if (process.env.NODE_ENV === "production" || !process.env.SPRITE_FAKE) return undefined;
  const found = (process.env.CHECK_FAKE ?? "").split(",").filter(Boolean);
  const refusals: string[] = ["refused", "under-18", "not-real", "no-person"] satisfies Refusal[];
  if (refusals.includes(found[0])) return { refused: found[0] as Refusal };
  return { warnings: found as Warning[], ...(found.includes("several-people") && { person: { top: 0, bottom: 1, left: 0, right: 0.5 } }) };
}

const signature = (payload: string, print: string) => createHmac("sha256", process.env.PHOTO_FINGERPRINT_SECRET!).update(`check:${print}:${payload}`).digest();

/** The answer for the browser to keep, so that no table has to say what was found in whose photo. */
function sealed(verdict: Verdict, print: string): string {
  const payload = Buffer.from(JSON.stringify({ verdict, until: Date.now() + DAY * 3_600_000 })).toString("base64url");
  return `${payload}.${signature(payload, print).toString("base64url")}`;
}

/** Undefined unless we gave this answer for this photo, within the last day. */
function opened(known: string, print: string): Verdict | undefined {
  const [payload, signed = ""] = known.split(".");
  const [ours, theirs] = [signature(payload, print), Buffer.from(signed, "base64url")];
  if (theirs.length !== ours.length || !timingSafeEqual(theirs, ours)) return undefined;
  const { verdict, until } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { verdict: Verdict; until: number };
  return Date.now() < until ? verdict : undefined;
}
