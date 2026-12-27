"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth/client";
import { PACK } from "@/lib/pack";
import { buyPack } from "./actions";
import styles from "./site-header.module.css";

/** The page to come back to, or null on the sign-in pages, whose address can hold a sign-in link's token. */
function usePage(): string | null {
  const path = usePathname();
  const query = useSearchParams().toString();
  if (path.startsWith("/sign-in")) return null;
  return query ? `${path}?${query}` : path;
}

/** Leads back to the page it is on. */
export function SignInLink({ label = "Sign in" }: { label?: string }) {
  const page = usePage();
  if (!page) return null;
  return (
    <Link href={`/sign-in?next=${encodeURIComponent(page)}`} className={styles.action}>
      {label}
    </Link>
  );
}

/** Goes to Stripe to pay for a pack, and from there back to the page it is on. */
export function BuyPack() {
  const page = usePage();
  const router = useRouter();
  const [state, setState] = useState<"ready" | "opening" | "failed">("ready");

  // Back from Stripe, the browser can show this page as it was left.
  useEffect(() => {
    const ready = ({ persisted }: PageTransitionEvent) => persisted && setState("ready");
    window.addEventListener("pageshow", ready);
    return () => window.removeEventListener("pageshow", ready);
  }, []);

  async function buy(from: string) {
    setState("opening");
    const checkout = await buyPack(from).catch(() => null);
    if (checkout) return window.location.assign(checkout);
    setState("failed");
    router.refresh(); // shows the way in, in case the sign-in has ended
  }

  if (!page) return null;
  return (
    <>
      <span role="alert">{state === "failed" ? "Checkout didn't open. Try again." : null}</span>
      <button type="button" className={styles.action} disabled={state === "opening"} onClick={() => buy(page)}>
        {state === "opening" ? "Opening checkout" : `Buy ${PACK.credits} credits for ${PACK.price}`}
      </button>
    </>
  );
}

export function SignOut({ email }: { email: string }) {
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
      <span role="alert">{state === "failed" ? "Signing out didn't work. Try again." : null}</span>
      <Link href="/account" className={`${styles.action} ${styles.email}`} title={email}>
        {email}
      </Link>
      <button type="button" className={styles.action} disabled={state === "leaving"} onClick={signOut}>
        Sign out
      </button>
    </>
  );
}
