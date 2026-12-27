import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { canSignIn, hasGoogle, memberEmail } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { signInProblem } from "./problem";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, error } = await searchParams;
  const back = safeNext(next);
  const email = await memberEmail(await headers());
  if (email && error !== "signed-in") redirect(back);
  return (
    <main>
      <h1>Sign in</h1>
      {!canSignIn() ? (
        <p>Sign-in isn&apos;t available yet.</p>
      ) : email ? (
        <>
          <p>You&apos;re already signed in as {email}. To use another account, sign out and open the link again.</p>
          <Link href="/">Stay signed in</Link>
        </>
      ) : (
        <SignInForm google={hasGoogle()} next={back} problem={error === "signed-in" ? null : signInProblem(error)} />
      )}
    </main>
  );
}
