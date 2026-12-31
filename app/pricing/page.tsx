import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { canBuy } from "@/lib/credits";
import { CREDITS_A_SPRITE, inCredits, PACK, PACKS } from "@/lib/pack";
import { FREE_A_BROWSER } from "@/lib/sprite-api";
import { GoBack } from "../go-back";
import { Cabinet, Machine } from "../machine/machine";
import styles from "../policy.module.css";
import { guestCredits, whoIsHere } from "../who";
import { Packs } from "./packs";

const inSprites = (count: number, free = "") => `${count}${free} ${count === 1 ? "sprite" : "sprites"}`;

const FIRST = FREE_A_BROWSER === 1 ? "Your first sprite is free" : `Your first ${inSprites(FREE_A_BROWSER)} are free`;
const RATE = `${inCredits(CREDITS_A_SPRITE)} ${CREDITS_A_SPRITE === 1 ? "makes" : "make"} 1 sprite.`;
const SIZES = new Intl.ListFormat("en-GB").format(PACKS.map(({ credits }) => String(credits)));

export const metadata: Metadata = {
  title: `SpriteBooth pricing: ${inSprites(FREE_A_BROWSER, " free")}, then ${inCredits(CREDITS_A_SPRITE)} each`,
  description: `${FIRST}, with no sign-in. After that, ${RATE} Coins come in packs of ${SIZES}, from $${PACK.dollars}.`,
};

/** What is free and what coins buy, for everybody. While nothing is for sale it leads to the home page, as the page of packs does. */
export default async function PricingPage() {
  const account = await whoIsHere();
  if (!canBuy() || !account) redirect("/");
  const credits = account === "guest" ? await guestCredits() : account.credits;
  return (
    <Machine account={account} face="input">
      <Cabinet
        title="Pricing"
        head={<GoBack />}
        screen={
          <div className={styles.policy} data-screen data-text>
            <p>
              {FIRST}. After that, {RATE}
            </p>
            <h2>Free</h2>
            <p>{inSprites(FREE_A_BROWSER)}. No sign-in.</p>
            <h2>Coins</h2>
            <p>{RATE}</p>
            <Packs account={account} credits={credits} />
          </div>
        }
        keys={null}
      />
    </Machine>
  );
}
