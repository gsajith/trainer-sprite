"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import styles from "./site-header.module.css";

/** Leads back to the page it is on. */
export function SignInLink() {
  const path = usePathname();
  const query = useSearchParams().toString();
  if (path.startsWith("/sign-in")) return null;
  return (
    <Link href={`/sign-in?next=${encodeURIComponent(query ? `${path}?${query}` : path)}`} className={styles.action}>
      Sign in
    </Link>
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
      <span className={styles.email} title={email}>
        {email}
      </span>
      <button type="button" className={styles.action} disabled={state === "leaving"} onClick={signOut}>
        Sign out
      </button>
    </>
  );
}
