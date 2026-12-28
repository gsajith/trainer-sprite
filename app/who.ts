import { cookies, headers } from "next/headers";
import { canSignIn, member } from "@/lib/auth/auth";
import { canBuy, creditBalance } from "@/lib/credits";
import { guestKey } from "@/lib/guest";
import type { Account } from "./account";

/** Who is here, for the header. A member's credits include those that this browser holds as a guest. Undefined while the server can't sign anybody in. */
export async function whoIsHere(): Promise<Account | undefined> {
  const request = await headers(); // read first, so no page is built ahead with the build's settings
  if (!canSignIn()) return undefined;
  const who = await member(request);
  if (!who) return "guest";
  return { email: who.email, credits: await balance(who.id, guestKey(await cookies())), canBuy: canBuy() };
}

/** What this browser holds as a guest. */
export const guestCredits = async () => balance(guestKey(await cookies()));

/** Undefined when the database doesn't answer. */
async function balance(...holders: (string | undefined)[]): Promise<number | undefined> {
  const known = holders.filter((holder) => holder !== undefined);
  if (!known.length) return 0;
  return creditBalance(...known).catch(() => {
    console.error("credits not shown: no answer from the database");
    return undefined;
  });
}
