"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import { COINS_PAGE } from "@/lib/pack";
import styles from "./lineup/lineup.module.css";

/** Who is here. `credits` is missing when the database didn't answer, because 0 would look like lost credits. */
export type Account = "guest" | { email: string; credits?: number; canBuy: boolean };

/** Session storage: the credits before a visit to the checkout, to tell afterwards how many came. */
export const BEFORE_BUYING = "credits-before";

export const inCredits = (count: number) => (count === 1 ? "1 coin" : `${count} coins`);

/** At the right of the header, with a member's credits unless the page shows them itself. A member's credits open a small menu with their address, which leads to their account, the page of packs unless they are on it, and the way out. */
export function AccountMenu({ account, counted }: { account: Account; counted?: boolean }) {
  const here = usePathname();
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
        {canBuy && here !== COINS_PAGE ? (
          <Link href={COINS_PAGE} className={styles.second}>
            Buy more coins
          </Link>
        ) : null}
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
