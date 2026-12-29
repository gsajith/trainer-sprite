import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, hasAccess } from "@/lib/access";
import { canBuy } from "@/lib/credits";
import { guestCredits, whoIsHere } from "../who";
import { Coins } from "./coins";

export const metadata: Metadata = { title: "Buy more coins" };

/** Every pack, for members and guests. Whoever can't buy one goes to the home page: everybody while nothing is for sale, and a guest without the access code. */
export default async function CoinsPage() {
  const jar = await cookies();
  const account = await whoIsHere();
  if (!canBuy() || !account || (account === "guest" && !hasAccess(jar.get(ACCESS_COOKIE)?.value))) redirect("/");
  return <Coins account={account} credits={account === "guest" ? await guestCredits() : account.credits} />;
}
