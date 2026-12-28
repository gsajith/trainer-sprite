import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn, hasGoogle, member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { canBuy } from "@/lib/credits";
import { buyPack } from "../actions";
import { guestCredits } from "../who";
import { signInProblem } from "./problem";
import { SignInView } from "./sign-in-view";

export const metadata: Metadata = { title: "Sign in" };

/** With `buy` it is the way to a pack: as a guest, or after signing in, which leads here again and on to the checkout. */
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const asked = await searchParams;
  // A sign-in that failed on the way to a pack leads here with that page as its `next`.
  const failed = asked.error ? /^\/sign-in\?(.*)/.exec(safeNext(asked.next))?.[1] : undefined;
  const { next, buy } = failed ? Object.fromEntries(new URLSearchParams(failed)) : asked;
  const back = safeNext(next);
  const buying = buy === "1" && canBuy();
  if (await member(await headers())) redirect((buying && !failed && (await buyPack(back, false))) || back);
  return (
    <SignInView
      back={back}
      buying={buying}
      credits={buying ? await guestCredits() : undefined}
      open={canSignIn()}
      google={hasGoogle()}
      problem={signInProblem(asked.error)}
    />
  );
}
