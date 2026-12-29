"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth/client";
import { PACK } from "@/lib/pack";
import { buyPack } from "./actions";
import { newAttempt, reportBack } from "./report-stage";
import styles from "./lineup/lineup.module.css";

/** Who is here. `credits` is missing when the database didn't answer, because 0 would look like lost credits. */
export type Account = "guest" | { email: string; credits?: number; canBuy: boolean };

/** Session storage: the credits before a visit to the checkout, to tell afterwards how many came. */
export const BEFORE_BUYING = "credits-before";

/** Session storage: the attempt that left for the checkout from the button here (lib/attempts.ts). */
const LEFT = "attempt-account";

export const inCredits = (count: number) => (count === 1 ? "1 coin" : `${count} coins`);

/** At the right of the header, with a member's credits unless the page shows them itself. A member's credits open a small menu with their address, which leads to their account, a pack and the way out. */
export function AccountMenu({ account, counted }: { account: Account; counted?: boolean }) {
  if (account === "guest") return <SignInLink className={styles.quiet} />;
  const { email, credits, canBuy } = account;
  return (
    <>
      <button type="button" className={styles.quiet} popoverTarget="account">
        {counted || credits === undefined ? "Account" : inCredits(credits)}
      </button>
      <div id="account" popover="auto" className={styles.menu}>
        <Link href="/account" className={styles.email} title={email}>
          {email}
        </Link>
        {canBuy ? <BuyPack credits={credits} className={styles.second} /> : null}
        <SignOut />
      </div>
    </>
  );
}

/** The page to come back to, or null on the sign-in pages, whose address can hold a sign-in link's token. */
function usePage(): string | null {
  const path = usePathname();
  const query = useSearchParams().toString();
  if (path.startsWith("/sign-in")) return null;
  return query ? `${path}?${query}` : path;
}

/** Leads back to the page it is on. */
export function SignInLink({ className }: { className?: string }) {
  const page = usePage();
  if (!page) return null;
  return (
    <Link href={`/sign-in?next=${encodeURIComponent(page)}`} className={className}>
      Sign in
    </Link>
  );
}

/** A member goes to Stripe to pay for the smallest pack, and from there back to the page it is on. */
export function BuyPack({ credits, className }: { credits?: number; className: string }) {
  const page = usePage();
  const router = useRouter();
  const [state, setState] = useState<"ready" | "opening" | "failed">("ready");

  // Back from Stripe, the browser can show this page as it was left.
  useEffect(() => {
    reportBack(LEFT);
    const ready = ({ persisted }: PageTransitionEvent) => {
      if (!persisted) return;
      reportBack(LEFT);
      setState("ready");
    };
    window.addEventListener("pageshow", ready);
    return () => window.removeEventListener("pageshow", ready);
  }, []);

  async function buy(from: string) {
    setState("opening");
    const begin = newAttempt("account");
    const checkout = await buyPack(from, false, PACK.credits, begin).catch(() => null);
    if (checkout) {
      sessionStorage.setItem(LEFT, begin.attempt);
      if (credits !== undefined) sessionStorage.setItem(BEFORE_BUYING, String(credits));
      return window.location.assign(checkout);
    }
    setState("failed");
    router.refresh(); // in case the sign-in has ended
  }

  if (!page) return null;
  return (
    <>
      <div role="alert" className={styles.text}>
        {state === "failed" ? "Checkout didn't open. Try again." : null}
      </div>
      <button type="button" className={className} disabled={state === "opening"} onClick={() => buy(page)}>
        {state === "opening" ? "Opening checkout" : `${inCredits(PACK.credits)} for $${PACK.dollars}`}
      </button>
    </>
  );
}

function SignOut() {
  const router = useRouter();
  const [state, setState] = useState<"ready" | "leaving" | "failed">("ready");

  async function signOut() {
    setState("leaving");
    const { error } = await authClient.signOut().catch(() => ({ error: true }));
    setState(error ? "failed" : "leaving");
    if (!error) router.refresh(); // renders the header again, without this button
  }

  return (
    <>
      <div role="alert" className={styles.text}>
        {state === "failed" ? "Signing out didn't work. Try again." : null}
      </div>
      <button type="button" className={styles.quiet} disabled={state === "leaving"} onClick={signOut}>
        Sign out
      </button>
    </>
  );
}
