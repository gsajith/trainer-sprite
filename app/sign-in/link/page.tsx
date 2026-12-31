import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { canSignIn, linkEmail, logFailure, memberEmail } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { Confirm } from "./confirm";

export const metadata: Metadata = { title: "Sign in" };

/**
 * Where an emailed link leads. Signing in takes a click here, on a page that names the account: anybody can send a
 * link to their own, and mail scanners open links too.
 */
export default async function LinkPage({ searchParams }: PageProps<"/sign-in/link">) {
  const { token, next, by } = await searchParams;
  let problem = "link";
  const email =
    canSignIn() && typeof token === "string"
      ? await linkEmail(token).catch((error) => {
          logFailure(error);
          problem = "failed";
        })
      : null;
  if (!email) redirect(`/sign-in?error=${problem}&next=${encodeURIComponent(safeNext(next))}`);
  return <Confirm email={email} current={await memberEmail(await headers())} token={String(token)} next={safeNext(next)} by={typeof by === "string" ? by : undefined} />;
}
