"use server";

import { isAPIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, logFailure } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";

/** Uses the link up and signs in, in place of whoever was signed in here. */
export async function openLink(form: FormData): Promise<void> {
  const next = safeNext(form.get("next"));
  try {
    await auth().api.magicLinkVerify({ query: { token: String(form.get("token")) }, headers: await headers() });
  } catch (error) {
    const used = isAPIError(error);
    if (!used) logFailure(error);
    redirect(`/sign-in?error=${used ? "link" : "failed"}&next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}
