import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useState, useTransition } from "react";
import { choosePhoto, forgetPacksPhoto, photoBack, readyPhoto } from "@/lib/kept-photo";
import type { Account } from "../account";
import { buyPack } from "../actions";
import { LEFT_PACKS, PACKS_ATTEMPT } from "../checkout-notes";
import { newAttempt, reportBack } from "../report-stage";
import type { Checkout } from "../sprite-screen";

/** Who buys, for the note that tells afterwards whose coins came. */
export const visitorOf = (account: Account) => (account === "guest" ? account : account.email);

/** The way to the checkout from `page`, for the page of packs and the one with the prices. `credits` are those the visitor has, unknown when the database didn't answer. */
export function useCheckout(page: string, account: Account, credits?: number) {
  const router = useRouter();
  const [, startAsking] = useTransition();
  const [checkout, setCheckout] = useState<Checkout>({});
  const [way, setWay] = useState<{ address: string; attempt: string; /** Keeps the chosen photo. */ keep?: () => void }>();
  const refresh = useCallback(() => router.refresh(), [router]);

  // Back from the checkout, the browser can show this page as it was left.
  const asLeft = useEffectEvent(({ persisted }: PageTransitionEvent) => {
    if (!persisted) return;
    reportBack(PACKS_ATTEMPT);
    sessionStorage.removeItem(LEFT_PACKS);
    forgetPacksPhoto(); // the page still has it
    setCheckout({});
    refresh(); // it may be paid after all, in another tab
  });
  // The photo is for the home page, which comes next.
  const takePhoto = useEffectEvent(() => {
    const by = visitorOf(account);
    const file = photoBack(by);
    if (file) choosePhoto({ file, by });
  });
  useEffect(() => {
    takePhoto();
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
      const [address, keep] = await Promise.all([buyPack(page, account === "guest", pack, begin).catch(() => null), readyPhoto(visitorOf(account))]);
      if (address) return startAsking(() => setWay({ address, attempt: begin.attempt, keep }));
      setCheckout({ failed: true });
      refresh(); // shows a guest's page, in case the sign-in has ended
    });
  }

  const leave = useEffectEvent(({ address, attempt, keep }: NonNullable<typeof way>) => {
    sessionStorage.setItem(PACKS_ATTEMPT, attempt);
    if (credits !== undefined) sessionStorage.setItem(LEFT_PACKS, JSON.stringify({ by: visitorOf(account), had: credits }));
    keep?.(); // last, because it can fill the storage
    location.assign(address);
  });
  useEffect(() => {
    if (way) leave(way);
  }, [way]);

  return { checkout, pay, refresh };
}
