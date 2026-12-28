"use server";

import { cookies, headers } from "next/headers";
import { ACCESS_COOKIE, hasAccess, visitorKey } from "@/lib/access";
import { member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { type Buyer, canBuy, GUEST_CHECKOUTS, openCheckout, reason } from "@/lib/credits";
import { guestCookie, guestCookieSettings, guestValue, keyOfGuest, newGuestValue } from "@/lib/guest";
import { take } from "@/lib/match-store";

/**
 * The address of a Stripe page that sells one pack and leads back to `page`. Null when Stripe doesn't answer. `guest` says
 * that the page offered a guest's pack: a member whose sign-in has ended since gets null, because their account wouldn't get the credits.
 */
export async function buyPack(page: string, guest: boolean): Promise<string | null> {
  if (!canBuy()) return null;
  try {
    const buyer = (await member(await headers())) ?? (guest ? await thisBrowser() : null);
    if (!buyer) return null;
    return await openCheckout(buyer, safeNext(page));
  } catch (error) {
    console.error(`checkout didn't open: ${reason(error)}`);
    return null;
  }
}

/** The browser as a buyer. It gets the cookie that will hold its credits, or the one it has for longer. Null without the access code, or when its address has opened too many. */
async function thisBrowser(): Promise<Buyer | null> {
  const jar = await cookies();
  if (!hasAccess(jar.get(ACCESS_COOKIE)?.value) || !(await take(GUEST_CHECKOUTS, visitorKey(await headers())))) return null;
  const value = guestValue(jar) ?? newGuestValue();
  jar.set(guestCookie(), value, guestCookieSettings());
  return { browser: keyOfGuest(value) };
}
