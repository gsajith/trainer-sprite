import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn, hasGoogle, memberEmail } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { signInProblem } from "./problem";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, error } = await searchParams;
  const back = safeNext(next);
  if (await memberEmail(await headers())) redirect(back);
  return (
    <main>
      <h1>Sign in</h1>
      {canSignIn() ? <SignInForm google={hasGoogle()} next={back} problem={signInProblem(error)} /> : <p>Sign-in isn&apos;t available yet.</p>}
    </main>
  );
}
