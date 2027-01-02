import { cookies, headers } from "next/headers";
import { cache } from "react";
import { browserKey, freeSpriteKey, VISITOR_COOKIE } from "@/lib/access";
import { canSignIn, member } from "@/lib/auth/auth";
import { canBuy, creditBalance } from "@/lib/credits";
import { guestKey } from "@/lib/guest";
import { hasFreeSprite, type OwnSprite, ownSprites, usedFreeSprite } from "@/lib/runs";
import type { Account } from "./account";

/** The member who is signed in, looked up once for a page. */
export const signedIn = cache(async () => member(await headers()));

/** Who is here, for the header. A member's credits include those that this browser holds as a guest. Undefined while the server can't sign anybody in. */
export async function whoIsHere(): Promise<Account | undefined> {
  await headers(); // read first, so no page is built ahead with the build's settings
  if (!canSignIn()) return undefined;
  const who = await signedIn();
  if (!who) return "guest";
  return { email: who.email, credits: await balance(who.id, guestKey(await cookies())), canBuy: canBuy() };
}

/** What this browser holds as a guest. */
export const guestCredits = async () => balance(guestKey(await cookies()));

/** Who is here, the credits they can spend, and how many sprites they can still make: the free one while they have it, and those. */
export async function whoCanMake(): Promise<{ account?: Account; credits?: number; left?: number }> {
  const [jar, request] = [await cookies(), await headers()];
  const browser = jar.get(VISITOR_COOKIE)?.value;
  const [account, asGuest, free] = await Promise.all([
    whoIsHere(),
    guestCredits(),
    hasFreeSprite(freeSpriteKey(browser ?? "", request), browser && browserKey(browser)).catch(() => undefined),
  ]);
  const credits = typeof account === "object" ? account.credits : asGuest;
  // Both are unknown when the database doesn't answer, so the page promises nothing.
  return { account, credits, left: credits === undefined || free === undefined ? undefined : credits + (free ? 1 : 0) };
}

/** Whether this browser has had its free sprite. Without an answer from the database it hasn't, and the home page says the rest. */
export async function freeSpriteUsed(): Promise<boolean> {
  const browser = (await cookies()).get(VISITOR_COOKIE)?.value;
  return !!browser && usedFreeSprite(browserKey(browser)).catch(() => false);
}

/** Undefined when the database doesn't answer. */
async function balance(...holders: (string | undefined)[]): Promise<number | undefined> {
  const known = holders.filter((holder) => holder !== undefined);
  if (!known.length) return 0;
  return creditBalance(...known).catch(() => {
    console.error("credits not shown: no answer from the database");
    return undefined;
  });
}

/** For the box under the machine. Without an answer from the database the page still works. */
export async function spritesHere(): Promise<OwnSprite[]> {
  const browser = (await cookies()).get(VISITOR_COOKIE)?.value;
  try {
    const who = canSignIn() ? await signedIn() : null;
    return await ownSprites(browser && browserKey(browser), who?.id);
  } catch {
    console.error("sprites not shown: no answer from the database");
    return [];
  }
}
