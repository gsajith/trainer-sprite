"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useState, useTransition } from "react";
import { COINS_ADDED, COINS_PAGE } from "@/lib/pack";
import type { Account } from "../account";
import { buyPack } from "../actions";
import { forgetOthers, forgetPackKeys, LEFT_PACKS, PACKS_ATTEMPT } from "../checkout-notes";
import { clearWord } from "../clear-word";
import { newAttempt, reportBack } from "../report-stage";
import type { OwnSprite } from "@/lib/runs";
import type { Checkout } from "../sprite-screen";
import { beingMade, useOthers } from "../run-end";
import { CoinsView } from "./coins-view";

const NONE: OwnSprite[] = [];

/** `credits` are those this visitor can spend here, unknown when the database didn't answer. `free` says that a free sprite is left too, which the slot counts as the home page's does. */
type Props = { account: Account; credits?: number; free?: boolean; sprites?: OwnSprite[] };

/** The page of packs, which a buyer leaves for the checkout and comes back to. */
export function Coins({ account, credits, free, sprites = NONE }: Props) {
  const router = useRouter();
  const [, startAsking] = useTransition();
  const [checkout, setCheckout] = useState<Checkout>({});
  const [way, setWay] = useState<{ address: string; attempt: string }>();
  /** The last checkout brought so many coins. */
  const [added, setAdded] = useState<number>();
  const visitor = account === "guest" ? account : account.email;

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

  const refresh = useCallback(() => router.refresh(), [router]);
  useOthers(checkout.opening ? "" : beingMade(sprites), refresh); // reading the page again as the browser leaves for the checkout would lose the note of it

  // Back from the checkout, the browser can show this page as it was left.
  const asLeft = useEffectEvent(({ persisted }: PageTransitionEvent) => {
    if (!persisted) return;
    reportBack(PACKS_ATTEMPT);
    sessionStorage.removeItem(LEFT_PACKS);
    setCheckout({});
    refresh(); // it may be paid after all, in another tab
  });
  useEffect(() => {
    reportBack(PACKS_ATTEMPT); // also of one who paid, which counts more (app/report-stage.ts)
    const listen = (event: PageTransitionEvent) => asLeft(event);
    window.addEventListener("pageshow", listen);
    return () => window.removeEventListener("pageshow", listen);
  }, []);

  function pay(pack: number) {
    setCheckout({ opening: pack });
    const begin = newAttempt("coins page");
    // A guest's answer brings a cookie, and with it this page again. As one transition `way` waits until all of that is here: Safari shows an error page when the browser leaves before.
    startAsking(async () => {
      const address = await buyPack(COINS_PAGE, account === "guest", pack, begin).catch(() => null);
      if (address) return startAsking(() => setWay({ address, attempt: begin.attempt }));
      setCheckout({ failed: true });
      refresh(); // shows a guest's page, in case the sign-in has ended
    });
  }

  const leave = useEffectEvent(({ address, attempt }: NonNullable<typeof way>) => {
    sessionStorage.setItem(PACKS_ATTEMPT, attempt);
    if (credits !== undefined) sessionStorage.setItem(LEFT_PACKS, JSON.stringify({ by: visitor, had: credits }));
    location.assign(address);
  });
  useEffect(() => {
    if (way) leave(way);
  }, [way]);

  const goHome = useCallback(() => router.push("/"), [router]);
  return <CoinsView sprites={sprites} account={account} left={credits === undefined ? undefined : credits + (free ? 1 : 0)} checkout={checkout} added={added} onPack={pay} onHome={goHome} soon={() => router.prefetch("/")} />;
}
