"use server";

import { headers } from "next/headers";
import { member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { canBuy, openCheckout, reason } from "@/lib/credits";

/** The address of a Stripe page that sells one pack and leads back to `page`. Null for a guest, or when Stripe doesn't answer. */
export async function buyPack(page: string): Promise<string | null> {
  const buyer = canBuy() ? await member(await headers()) : null;
  if (!buyer) return null;
  try {
    return await openCheckout(buyer, safeNext(page));
  } catch (error) {
    console.error(`checkout didn't open: ${reason(error)}`);
    return null;
  }
}
