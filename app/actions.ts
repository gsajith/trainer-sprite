"use server";

import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { ACCESS_COOKIE, hasAccess, visitorKey } from "@/lib/access";
import { member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { isAttempt, note } from "@/lib/attempts";
import { type Buyer, canBuy, CHECKOUTS, openCheckout, reason } from "@/lib/credits";
import { guestCookie, guestCookieSettings, guestValue, keyOfGuest, newGuestValue } from "@/lib/guest";
import { take } from "@/lib/match-store";
import { PACK, packOf } from "@/lib/pack";

/**
 * The address of a Stripe page that sells the pack of so many `credits` and leads back to `page`. Null when there is no such pack,
 * when Stripe doesn't answer or has another price for it, or when the buyer's address has asked too often. `guest` says that the page offered a guest's pack:
 * a member whose sign-in has ended since gets null, because their account wouldn't get the credits.
 * `attempt` is the one that the home page has started (app/report-stage.ts). The account's button has none, so it starts here.
 */
export async function buyPack(page: string, guest: boolean, credits = PACK.credits, attempt?: string): Promise<string | null> {
  const pack = packOf(credits); // the browser can ask for anything
  if (!pack) return null;
  const known = isAttempt(attempt);
  const id = known ? attempt : randomUUID();
  let asGuest = guest;
  let mayBuy = false;
  let address: string | null = null;
  try {
    if (canBuy()) {
      const request = await headers();
      const who = await member(request);
      asGuest = !who;
      const buyer = who ?? (guest ? await thisBrowser() : null);
      mayBuy = !!buyer && (await take(CHECKOUTS, visitorKey(request)));
      if (buyer && mayBuy) address = await openCheckout(buyer, safeNext(page), pack, id);
    }
  } catch (error) {
    console.error(`checkout didn't open: ${reason(error)}`);
  }
  // Whoever may not buy can't start an attempt here either, or anybody could fill the table.
  note(id, [...(known ? [] : [{ stage: "start", detail: "account" } as const]), { stage: "pack", pack: pack.credits, guest: asGuest }, { stage: "checkout", detail: address ? "opened" : "failed" }], mayBuy ? undefined : "start");
  return address;
}

/** The browser as a buyer. It gets the cookie that will hold its credits, or the one it has for longer. Null without the access code. */
async function thisBrowser(): Promise<Buyer | null> {
  const jar = await cookies();
  if (!hasAccess(jar.get(ACCESS_COOKIE)?.value)) return null;
  const value = guestValue(jar) ?? newGuestValue();
  jar.set(guestCookie(), value, guestCookieSettings());
  return { browser: keyOfGuest(value) };
}
