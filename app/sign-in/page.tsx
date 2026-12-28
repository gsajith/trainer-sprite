import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn, hasGoogle, member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { canBuy } from "@/lib/credits";
import { BuyPack } from "../account";
import { buyPack } from "../actions";
import { Lineup } from "../lineup/lineup";
import styles from "../lineup/lineup.module.css";
import { guestCredits } from "../who";
import { signInProblem } from "./problem";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

/** With `buy` it is the way to a pack: as a guest, or after signing in, which leads here again and on to the checkout. */
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, error, buy } = await searchParams;
  const back = safeNext(next);
  const buying = buy === "1" && canBuy();
  if (await member(await headers())) redirect((buying && (await buyPack(back, false))) || back);
  return (
    // Room for the whole form with a message of two lines above it, so nothing moves when one comes.
    <Lineup title="Sign in" text={canSignIn() ? null : "Sign-in isn't available yet."} box={buying ? "27.5rem" : "20.5rem"}>
      {buying ? (
        <>
          <BuyPack guest back={back} credits={await guestCredits()} label="Checkout as guest" className={`${styles.second} ${styles.wide}`} />
          <p className={styles.text}>Coins stay in this browser. Sign in below to use your coins everywhere.</p>
        </>
      ) : null}
      {canSignIn() ? <SignInForm google={hasGoogle()} next={buying ? `/sign-in?buy=1&next=${encodeURIComponent(back)}` : back} problem={signInProblem(error)} /> : null}
    </Lineup>
  );
}
