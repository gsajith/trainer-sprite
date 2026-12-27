import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { member } from "@/lib/auth/auth";
import { canBuy, creditBalance } from "@/lib/credits";
import { memberSprites } from "@/lib/runs";
import { SafeError } from "@/lib/safe-error";
import { AccountView } from "./account-view";

export const metadata: Metadata = { title: "Your account" };

/** For members only. It needs no access code, so that nobody is kept from deleting their account. */
export default async function AccountPage() {
  const who = await member(await headers());
  if (!who) redirect("/sign-in?next=/account");
  const [credits, sprites] = await Promise.all([creditBalance(who.id), memberSprites(who.id)]).catch(() => {
    throw new SafeError("account page: no answer from the database"); // the original can quote a setting, and Next.js logs what it gets
  });
  return <AccountView email={who.email} credits={credits} canBuy={canBuy()} sprites={sprites} />;
}
