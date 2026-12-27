import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn, hasGoogle, memberEmail } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { Lineup } from "../lineup/lineup";
import { signInProblem } from "./problem";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, error } = await searchParams;
  const back = safeNext(next);
  if (await memberEmail(await headers())) redirect(back);
  return (
    <Lineup title="Sign in" text={canSignIn() ? null : "Sign-in isn't available yet."}>
      {canSignIn() ? <SignInForm google={hasGoogle()} next={back} problem={signInProblem(error)} /> : null}
    </Lineup>
  );
}
