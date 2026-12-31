"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { browserKey, VISITOR_COOKIE } from "@/lib/access";
import { member } from "@/lib/auth/auth";
import { deleteOwnSprite, isRunId } from "@/lib/runs";

/** Deletes a sprite of this browser or of the signed-in member, and shows its page again, which is then gone. Returns what went wrong. */
export async function deleteSprite(run: string): Promise<string | null> {
  const browser = (await cookies()).get(VISITOR_COOKIE)?.value;
  const who = await member(await headers());
  if (!isRunId(run) || !(browser || who)) redirect("/");
  try {
    await deleteOwnSprite(run, browser && browserKey(browser), who?.id);
  } catch {
    console.error("delete failed: no answer from the database");
    return "That didn't work. Try again.";
  }
  revalidatePath("/", "layout"); // so that going back to the home page doesn't show it from the browser's memory
  redirect(`/sprite/${run}`);
}
