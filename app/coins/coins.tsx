"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { COINS_ADDED, COINS_PAGE } from "@/lib/pack";
import type { Account } from "../account";
import { forgetOthers, forgetPackKeys, LEFT_PACKS } from "../checkout-notes";
import { clearWord } from "../clear-word";
import type { OwnSprite } from "@/lib/runs";
import { beingMade, useOthers } from "../run-end";
import { CoinsView } from "./coins-view";
import { useCheckout, visitorOf } from "./use-checkout";

const NONE: OwnSprite[] = [];

/** `credits` are those this visitor can spend here, unknown when the database didn't answer. `free` says that a free sprite is left too, which the slot counts as the home page's does. */
type Props = { account: Account; credits?: number; free?: boolean; sprites?: OwnSprite[] };

/** The page of packs, which a buyer leaves for the checkout and comes back to. */
export function Coins({ account, credits, free, sprites = NONE }: Props) {
  const router = useRouter();
  const { checkout, pay, refresh } = useCheckout(COINS_PAGE, account, credits);
  /** The last checkout brought so many coins. */
  const [added, setAdded] = useState<number>();
  const visitor = visitorOf(account);

  /** Not while a policy page lies over this one: the address is that page's then, and says nothing of a payment. */
  const uncovered = usePathname() === COINS_PAGE;
  /** Back with new credits or without them. Before the payment is confirmed the way back leads to the home page (app/api/credits/return). */
  const comeBack = useEffectEvent(() => {
    const left = sessionStorage.getItem(LEFT_PACKS);
    if (!left || credits === undefined) return;
    const { by, had } = JSON.parse(left) as { by: string; had: number };
    const paid = by === visitor && location.search.slice(1) === COINS_ADDED; // somebody else can be here now, whose count says nothing of it
    sessionStorage.removeItem(LEFT_PACKS);
    clearWord(COINS_PAGE);
    if (paid) forgetPackKeys();
    setAdded(paid && credits > had ? credits - had : undefined);
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the server can't see the storage, so it is read after the first render
  useEffect(() => void (uncovered && comeBack()), [credits, visitor, uncovered]);
  useEffect(() => void (uncovered && forgetOthers(visitor)), [visitor, uncovered]); // after that has read them

  useOthers(checkout.opening ? "" : beingMade(sprites), refresh); // reading the page again as the browser leaves for the checkout would lose the note of it

  const goHome = useCallback(() => router.push("/"), [router]);
  return <CoinsView sprites={sprites} account={account} left={credits === undefined ? undefined : credits + (free ? 1 : 0)} checkout={checkout} added={added} onPack={pay} onHome={goHome} soon={() => router.prefetch("/")} />;
}
