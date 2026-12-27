import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn, linkEmail, logFailure, memberEmail } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import styles from "../sign-in.module.css";
import { openLink } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

/**
 * Where an emailed link leads. Signing in takes a click here, on a page that names the account: anybody can send a
 * link to their own, and mail scanners open links too.
 */
export default async function LinkPage({ searchParams }: PageProps<"/sign-in/link">) {
  const { token, next } = await searchParams;
  let problem = "link";
  const email =
    canSignIn() && typeof token === "string"
      ? await linkEmail(token).catch((error) => {
          logFailure(error);
          problem = "failed";
        })
      : null;
  if (!email) redirect(`/sign-in?error=${problem}&next=${encodeURIComponent(safeNext(next))}`);
  const current = await memberEmail(await headers());
  return (
    <main>
      <h1>Sign in</h1>
      <p className={styles.sent}>
        This signs you in as <strong>{email}</strong>
        {current && current !== email ? `, and out of ${current}` : null}.
      </p>
      <form action={openLink} className={styles.confirm}>
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="next" value={safeNext(next)} />
        <button className={styles.primary}>Sign in</button>
      </form>
    </main>
  );
}
