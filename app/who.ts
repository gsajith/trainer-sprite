import { headers } from "next/headers";
import { canSignIn, member } from "@/lib/auth/auth";
import { canBuy, creditBalance } from "@/lib/credits";
import type { Account } from "./account";

/** Who is here, for the header. Undefined while the server can't sign anybody in. */
export async function whoIsHere(): Promise<Account | undefined> {
  const request = await headers(); // read first, so no page is built ahead with the build's settings
  if (!canSignIn()) return undefined;
  const who = await member(request);
  if (!who) return "guest";
  const credits = await creditBalance(who.id).catch(() => {
    console.error("credits not shown: no answer from the database");
    return undefined;
  });
  return { email: who.email, credits, canBuy: canBuy() };
}
