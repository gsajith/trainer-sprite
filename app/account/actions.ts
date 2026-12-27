"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { eraseMember } from "@/lib/account";
import { auth, member } from "@/lib/auth/auth";
import { creditBalance } from "@/lib/credits";

/** Deletes the signed-in member's account and signs them out. `named` is how many credits the confirmation said they lose. Returns what went wrong. */
export async function deleteAccount(named: number): Promise<string | null> {
  const request = await headers();
  const who = await member(request);
  if (!who) redirect("/sign-in?next=/account");
  try {
    // A pack bought in another tab must not go unmentioned. Written so that anything but a number stops here too.
    if (!((await creditBalance(who.id)) <= named)) {
      revalidatePath("/account");
      return "You have more credits than this page showed. Check the number and try again.";
    }
    await eraseMember(who);
  } catch {
    console.error("account not deleted: no answer from the database");
    return "That didn't work. Try again.";
  }
  await auth().api.signOut({ headers: request }).catch(() => {}); // takes the cookie away. Its session is gone already
  revalidatePath("/", "layout"); // so that going back doesn't show their sprites from the browser's memory
  redirect("/account/deleted");
}
