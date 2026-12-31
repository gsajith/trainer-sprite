"use server";

import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { VISITOR_COOKIE, visitorKey } from "@/lib/access";
import { member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { type Begin, beginOf, note, startOf } from "@/lib/attempts";
import { type Buyer, canBuy, CHECKOUTS, openCheckout, reason } from "@/lib/credits";
import { type Health, tell } from "@/lib/health";
import { guestCookie, guestCookieSettings, guestValue, keyOfGuest, newGuestValue } from "@/lib/guest";
import { take } from "@/lib/match-store";
import { PACK, packOf } from "@/lib/pack";

/**
 * The address of a Stripe page that sells the pack of so many `credits` and leads back to `page`. Null when there is no such pack,
 * when Stripe doesn't answer or has another price for it, or when the buyer's address has asked too often. `guest` says that the page offered a guest's pack:
 * a member whose sign-in has ended since gets null, because their account wouldn't get the credits.
 * `begin` is the attempt that the page has started (app/report-stage.ts). It is noted here too, because the page's own report can get lost.
 */
export async function buyPack(page: string, guest: boolean, credits = PACK.credits, begin?: Begin): Promise<string | null> {
  const pack = packOf(credits); // the browser can ask for anything
  if (!pack) return null;
  const start: Begin = beginOf(begin) ?? { attempt: randomUUID(), detail: "coins page" }; // a page from before a deploy says nothing of it
  let asGuest = guest;
  let mayBuy = false;
  let address: string | null = null;
  let stuck: Extract<Health, { event: "checkout not opened" }>["reason"] = "settings";
  try {
    if (canBuy()) {
      stuck = "database";
      const request = await headers();
      const who = await member(request);
      asGuest = !who;
      const buyer = who ?? (guest ? await thisBrowser() : null);
      mayBuy = !!buyer && (await take(CHECKOUTS, visitorKey(request)));
      stuck = !buyer ? "no buyer" : mayBuy ? "payment page" : "limit";
      if (buyer && mayBuy) address = await openCheckout(buyer, safeNext(page), pack, start.attempt, start.source);
    }
  } catch (error) {
    console.error(`checkout didn't open: ${reason(error)}`);
  }
  if (!address) tell({ event: "checkout not opened", reason: stuck });
  // Whoever may not buy can't start an attempt here either, or anybody could fill the table.
  note(start.attempt, [startOf(start), { stage: "pack", pack: pack.credits, guest: asGuest }, { stage: "checkout", detail: address ? "opened" : "failed" }], mayBuy ? undefined : "start", start);
  return address;
}

/** The browser as a buyer. It gets the cookie that will hold its credits, or the one it has for longer. Null for a browser that keeps no cookies: it would pay for credits that it can't hold. */
async function thisBrowser(): Promise<Buyer | null> {
  const jar = await cookies();
  if (!jar.get(VISITOR_COOKIE)) return null; // the pages with packs give every browser one (proxy.ts)
  const value = guestValue(jar) ?? newGuestValue();
  jar.set(guestCookie(), value, guestCookieSettings());
  return { browser: keyOfGuest(value) };
}
