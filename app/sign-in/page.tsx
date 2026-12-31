import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn, hasGoogle, member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { signInProblem } from "./problem";
import { SignInView } from "./sign-in-view";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, error } = await searchParams;
  const back = safeNext(next);
  if (await member(await headers())) redirect(back);
  return (
    <SignInView back={back} open={canSignIn()} google={hasGoogle()} problem={signInProblem(error)} typing={!!error && ![error].flat().includes("google")} />
  );
}
