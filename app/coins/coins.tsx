"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useState, useTransition } from "react";
import { COINS_ADDED, COINS_PAGE, COINS_WAIT } from "@/lib/pack";
import type { Account } from "../account";
import { buyPack } from "../actions";
import { clearWord } from "../clear-word";
import { newAttempt, reportBack } from "../report-stage";
import type { Checkout } from "../sprite-screen";
import { useLooks } from "../use-looks";
import { CoinsView } from "./coins-view";

/** Session storage: who left for the checkout from here and the credits they had, as JSON. */
const LEFT = "left-coins-page";
/** Session storage: the attempt that they left with (lib/attempts.ts). */
const ATTEMPT = "attempt-coins-page";

/** `credits` are those this visitor can spend here, unknown when the database didn't answer. `free` says that a free sprite is left too, which the slot counts as the home page's does. */
type Props = { account: Account; credits?: number; free?: boolean };

/** The page of packs, which a buyer leaves for the checkout and comes back to. */
export function Coins({ account, credits, free }: Props) {
  const router = useRouter();
  const [, startAsking] = useTransition();
  const [checkout, setCheckout] = useState<Checkout>({});
  const [way, setWay] = useState<{ address: string; attempt: string }>();
  /** What came of the last checkout: so many coins, or a payment that isn't confirmed yet. */
  const [bought, setBought] = useState<{ added?: number; waits?: boolean }>({});
  const visitor = account === "guest" ? account : account.email;

  /** Not while a policy page lies over this one: the address is that page's then, and says nothing of a payment. */
  const uncovered = usePathname() === COINS_PAGE;
  /** Back with new credits, without them, or before the payment is confirmed. Asked again whenever the page has been read again. */
  const comeBack = useEffectEvent(() => {
    const left = sessionStorage.getItem(LEFT);
    if (!left || credits === undefined) return;
    const { by, had } = JSON.parse(left) as { by: string; had: number };
    // "Buy more coins" on a policy page that lay over drops the word about a payment that is still waited for.
    if (bought.waits && !location.search) history.replaceState(null, "", `${COINS_PAGE}?${COINS_WAIT}`);
    const says = location.search.slice(1);
    const paid = by === visitor && (says === COINS_ADDED || says === COINS_WAIT); // somebody else can be here now, whose count says nothing of it
    const added = credits - had;
    if (paid && added <= 0 && says === COINS_WAIT) return setBought({ waits: true });
    sessionStorage.removeItem(LEFT);
    clearWord(COINS_PAGE);
    setBought(paid && added > 0 ? { added } : {});
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the server can't see the storage, so it is read after the first render
  useEffect(() => void (uncovered && comeBack()), [credits, visitor, uncovered]);

  const refresh = useCallback(() => router.refresh(), [router]);
  useLooks(!!bought.waits, refresh);

  // Back from the checkout, the browser can show this page as it was left.
  const asLeft = useEffectEvent(({ persisted }: PageTransitionEvent) => {
    if (!persisted) return;
    reportBack(ATTEMPT);
    if (!bought.waits) sessionStorage.removeItem(LEFT);
    setCheckout({});
    refresh(); // it may be paid after all, in another tab
  });
  useEffect(() => {
    reportBack(ATTEMPT); // also of one who paid, which counts more (app/report-stage.ts)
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
    sessionStorage.setItem(ATTEMPT, attempt);
    if (credits !== undefined) sessionStorage.setItem(LEFT, JSON.stringify({ by: visitor, had: credits }));
    location.assign(address);
  });
  useEffect(() => {
    if (way) leave(way);
  }, [way]);

  const goHome = useCallback(() => router.push("/"), [router]);
  return <CoinsView account={account} left={credits === undefined ? undefined : credits + (free ? 1 : 0)} checkout={checkout} {...bought} onPack={pay} onHome={goHome} soon={() => router.prefetch("/")} />;
}
