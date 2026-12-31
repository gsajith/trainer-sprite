import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, browserKey, freeSpriteKey, hasAccess, VISITOR_COOKIE } from "@/lib/access";
import { canBuy } from "@/lib/credits";
import { hasFreeSprite } from "@/lib/runs";
import { guestCredits, whoIsHere } from "../who";
import { Coins } from "./coins";

export const metadata: Metadata = { title: "Buy more coins" };

/** Every pack, for members and guests. Whoever can't buy one goes to the home page: everybody while nothing is for sale, and a guest without the access code. */
export default async function CoinsPage() {
  const jar = await cookies();
  const account = await whoIsHere();
  if (!canBuy() || !account || (account === "guest" && !hasAccess(jar.get(ACCESS_COOKIE)?.value))) redirect("/");
  const browser = jar.get(VISITOR_COOKIE)?.value;
  const [credits, free] = await Promise.all([
    account === "guest" ? guestCredits() : account.credits,
    hasFreeSprite(freeSpriteKey(browser ?? "", await headers()), browser && browserKey(browser)).catch(() => false), // the coins are what counts here
  ]);
  return <Coins account={account} credits={credits} free={free} />;
}
