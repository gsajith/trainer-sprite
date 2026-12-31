"use client";

import { useEffect } from "react";
import { CREDITS_A_SPRITE, inCredits, type Pack, PACKS, PRICING_PAGE } from "@/lib/pack";
import type { Account } from "../account";
import { LEFT_PACKS } from "../checkout-notes";
import { useCheckout } from "../coins/use-checkout";
import machine from "../machine/machine.module.css";
import { Strip } from "../machine/strip";
import { useScreen } from "../use-screen";
import styles from "./packs.module.css";

/** What a sprite costs with the coins of this pack, to the nearest cent. */
function each({ credits, dollars }: Pack) {
  const cents = Math.round((dollars * 100 * CREDITS_A_SPRITE) / credits);
  return cents < 100 ? `${cents}¢` : `$${(cents / 100).toFixed(2)}`;
}

/** The pack keys with nothing but their price, each with what a sprite costs below it. */
export function Packs({ account, credits }: { account: Account; credits?: number }) {
  const { checkout, pay } = useCheckout(PRICING_PAGE, account, credits);
  useScreen("prices");
  useEffect(() => sessionStorage.removeItem(LEFT_PACKS), []); // backed out of the checkout: the note names the buyer, and only a paid pack needs it
  return (
    <>
      <Strip said={checkout.failed ? "Checkout didn't open. Try again." : null} />
      <ul className={`${machine.packs} ${styles.packs}`}>
        {PACKS.map((pack) => (
          <li key={pack.credits}>
            <button type="button" className={`${machine.key} ${machine.pack}`} aria-disabled={!!checkout.opening} onClick={() => checkout.opening || pay(pack.credits)}>
              {checkout.opening === pack.credits ? (
                "Opening checkout"
              ) : (
                <>
                  <span>
                    {inCredits(pack.credits)}
                    <span className={machine.unseen}>, </span>
                  </span>
                  <span className={machine.price}>
                    <b>${pack.dollars}</b>
                  </span>
                </>
              )}
            </button>
            <p>{each(pack)} a sprite</p>
          </li>
        ))}
      </ul>
    </>
  );
}
