import { headers } from "next/headers";
import { canSignIn, member } from "@/lib/auth/auth";
import { canBuy, creditBalance } from "@/lib/credits";
import { BuyPack, SignInLink, SignOut } from "./account";
import styles from "./site-header.module.css";

/** Who is signed in, their credits, a way to buy more and a way out. Or a way in. Empty while the server can't sign anybody in. */
export async function SiteHeader() {
  const request = await headers(); // read first, so no page is built ahead with the build's settings
  if (!canSignIn()) return null;
  const who = await member(request);
  if (!who) return <header className={styles.header}><SignInLink /></header>;
  const credits = await balance(who.id);
  return (
    <header className={styles.header}>
      {credits === undefined ? null : <span>{credits === 1 ? "1 credit" : `${credits} credits`}</span>}
      {canBuy() ? <BuyPack /> : null}
      <SignOut email={who.email} />
    </header>
  );
}

/** Left out when the database doesn't answer, because 0 would look like lost credits. */
async function balance(id: string) {
  return creditBalance(id).catch(() => {
    console.error("credits not shown: no answer from the database");
    return undefined;
  });
}
