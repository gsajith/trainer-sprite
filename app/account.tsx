"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { authClient } from "@/lib/auth/client";
import { COINS_PAGE, inCredits } from "@/lib/pack";
import { memberHere } from "@/lib/visit";
import { forgetBuyer, forgetOthers } from "./checkout-notes";
import styles from "./lineup/lineup.module.css";
import { Strip } from "./machine/strip";

/** Who is here. `credits` is missing when the database didn't answer, because 0 would look like lost credits. */
export type Account = "guest" | { email: string; credits?: number; canBuy: boolean };

/** At the right of the header, with a member's credits unless the page shows them itself. A member's credits open a small menu with their address, which leads to their account, the page of packs unless they are on it, and the way out. */
export function AccountMenu({ account, counted }: { account: Account; counted?: boolean }) {
  const here = usePathname();
  const menu = useId(); // a policy page over another one has a menu too
  const visitor = account === "guest" ? account : account.email;
  // The home page and the page of packs read the notes first, and drop them themselves.
  const notes = here !== "/" && here !== COINS_PAGE;
  useEffect(() => void (notes && forgetOthers(visitor)), [notes, visitor]);
  useEffect(() => void (visitor !== "guest" && memberHere()), [visitor]);
  if (account === "guest") return <SignInLink className={styles.quiet} />;
  const { email, credits, canBuy } = account;
  return (
    <>
      <button type="button" className={styles.quiet} popoverTarget={menu}>
        {counted || credits === undefined ? "Account" : inCredits(credits)}
      </button>
      <div id={menu} popover="auto" className={styles.menu}>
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

/** Leads back to the page it is on, or `to` another. */
export function SignInLink({ className, to }: { className?: string; to?: string }) {
  const here = usePage();
  const page = to ?? here;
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
    let elsewhere = false; // a link was pressed meanwhile, whose page can still be on its way
    const hear = ({ target }: MouseEvent) => void (elsewhere ||= target instanceof Element && !!target.closest("a"));
    addEventListener("click", hear);
    const { error } = await authClient.signOut().catch(() => ({ error: true }));
    removeEventListener("click", hear);
    setState(error ? "failed" : "leaving");
    if (error) return;
    forgetBuyer();
    if (location.pathname === "/account" && !elsewhere) router.replace("/sign-in?next=/account"); // where that page sends a guest anyway, but it would leave nothing on the screen until then
    router.refresh(); // renders the header again, without this button
  }

  return (
    <>
      <Strip said={state === "failed" ? "Signing out didn't work. Try again." : null} />
      <button type="button" className={styles.quiet} disabled={state === "leaving"} onClick={signOut}>
        Sign out
      </button>
    </>
  );
}
