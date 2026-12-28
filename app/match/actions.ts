"use server";

import { cookies, headers } from "next/headers";
import { ACCESS_COOKIE, accessToken, isAccessCode, isSetUp, visitorKey } from "@/lib/access";
import { take } from "@/lib/match-store";

// The code is a word somebody could guess. The second limit is for guesses from many addresses, so
// one address must not be able to use it up: that would lock everyone else out.
const PER_VISITOR = { name: "unlock", most: 10, hours: 24 };
const IN_TOTAL = { name: "unlock", most: 100, hours: 24 };

/** Returns what went wrong, or null once the page is unlocked. */
export async function unlock(_: string | null, form: FormData): Promise<string | null> {
  if (!isSetUp()) return "This isn't set up on this server.";
  try {
    // Every try counts, before it is checked, so guesses sent all at once are counted too.
    const allowed = (await take(PER_VISITOR, visitorKey(await headers()))) && (await take(IN_TOTAL));
    if (!allowed) return "Too many tries. Try again later.";
  } catch {
    console.error("unlock failed: no answer from the database");
    return "Something went wrong. Try again.";
  }
  if (!isAccessCode(String(form.get("code") ?? "").trim())) return "That code isn't right.";
  (await cookies()).set(ACCESS_COOKIE, accessToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // with strict, somebody back from paying on Stripe's page would be asked for the code again. Other sites still can't send anything with it, only link here
    maxAge: 60 * 60 * 24 * 30,
  });
  return null; // the new cookie makes Next.js render the page the form is on again
}
