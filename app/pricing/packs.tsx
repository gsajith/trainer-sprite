"use client";

import { useEffect } from "react";
import { PRICING_PAGE } from "@/lib/pack";
import type { Account } from "../account";
import { LEFT_PACKS } from "../checkout-notes";
import { useCheckout } from "../coins/use-checkout";
import { PackKeys } from "../machine/buy";
import { Strip } from "../machine/strip";
import { useScreen } from "../use-screen";

/** The pack keys of somebody who is out of coins, which lead to the checkout from here too. */
export function Packs({ account, credits }: { account: Account; credits?: number }) {
  const { checkout, pay } = useCheckout(PRICING_PAGE, account, credits);
  useScreen("prices");
  useEffect(() => sessionStorage.removeItem(LEFT_PACKS), []); // backed out of the checkout: the note names the buyer, and only a paid pack needs it
  return (
    <>
      <Strip said={checkout.failed ? "Checkout didn't open. Try again." : null} />
      <PackKeys opening={checkout.opening} onPack={pay} />
    </>
  );
}
