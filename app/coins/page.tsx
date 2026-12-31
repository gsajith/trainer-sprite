import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { browserKey, freeSpriteKey, VISITOR_COOKIE } from "@/lib/access";
import { canBuy } from "@/lib/credits";
import { hasFreeSprite } from "@/lib/runs";
import { guestCredits, spritesHere, whoIsHere } from "../who";
import { Coins } from "./coins";

export const metadata: Metadata = { title: "Buy more coins" };

/** Every pack, for members and guests. While nothing is for sale it leads to the home page. */
export default async function CoinsPage() {
  const account = await whoIsHere();
  if (!canBuy() || !account) redirect("/");
  const browser = (await cookies()).get(VISITOR_COOKIE)?.value;
  const [credits, free, sprites] = await Promise.all([
    account === "guest" ? guestCredits() : account.credits,
    hasFreeSprite(freeSpriteKey(browser ?? "", await headers()), browser && browserKey(browser)).catch(() => false), // the coins are what counts here
    spritesHere(),
  ]);
  return <Coins account={account} credits={credits} free={free} sprites={sprites} />;
}
