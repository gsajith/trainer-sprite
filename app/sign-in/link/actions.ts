"use server";

import { isAPIError } from "better-auth/api";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { VISITOR_COOKIE } from "@/lib/access";
import { logFailure, spendLink } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";

/** Uses the link up and signs in, in place of whoever was signed in here. */
export async function openLink(form: FormData): Promise<void> {
  const next = safeNext(form.get("next"));
  try {
    await spendLink(String(form.get("token")), String(form.get("by")), await headers(), (await cookies()).get(VISITOR_COOKIE)?.value);
  } catch (error) {
    const used = isAPIError(error);
    if (!used) logFailure(error);
    redirect(`/sign-in?error=${used ? "link" : "failed"}&next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}
