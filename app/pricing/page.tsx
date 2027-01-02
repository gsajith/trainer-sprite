import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { canBuy } from "@/lib/credits";
import { CREDITS_A_SPRITE, inCredits, PACK } from "@/lib/pack";
import { FREE_A_BROWSER } from "@/lib/sprite-api";
import { Machine } from "../machine/machine";
import { freeSpriteUsed, guestCredits, whoIsHere } from "../who";
import { Prices } from "./prices";

const ONE = FREE_A_BROWSER === 1;
const FIRST = ONE ? "Your first sprite" : `Your first ${FREE_A_BROWSER} sprites`;
const FREE = `${FIRST} ${ONE ? "is" : "are"} free`;

export const metadata: Metadata = {
  title: `SpriteBooth pricing: ${FREE_A_BROWSER} free ${ONE ? "sprite" : "sprites"}, then ${inCredits(CREDITS_A_SPRITE)} each`,
  description: `${FREE}, with no sign-in. Save it, customize it and export it for free. More sprites cost coins, in packs from $${PACK.dollars}.`,
};

/** What is free and what coins buy, for everybody. While nothing is for sale it leads to the home page, as the page of packs does. */
export default async function PricingPage() {
  const account = await whoIsHere();
  if (!canBuy() || !account) redirect("/");
  const [credits, used] = await Promise.all([account === "guest" ? guestCredits() : account.credits, freeSpriteUsed()]);
  return (
    <Machine account={account} face="input" double>
      <Prices
        free={`${FREE}.`}
        first={`${FIRST} ${ONE ? "costs nothing and needs" : "cost nothing and need"}`}
        rate={`${inCredits(CREDITS_A_SPRITE)} ${CREDITS_A_SPRITE === 1 ? "makes" : "make"} 1 new sprite.`}
        account={account}
        credits={credits}
        used={used}
      />
    </Machine>
  );
}
