import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { member } from "@/lib/auth/auth";
import { counts } from "@/lib/attempts";
import { isOwner } from "@/lib/owner";
import { SafeError } from "@/lib/safe-error";
import { CountsView } from "./counts-view";

export const metadata: Metadata = { title: "Counts" };

/** How far buyers get, for the site's owner only. For any other member the page doesn't exist. */
export default async function CountsPage() {
  const who = await member(await headers());
  if (!who) redirect("/sign-in?next=/counts");
  if (!isOwner(who)) notFound();
  const found = await counts().catch(() => {
    throw new SafeError("counts page: no answer from the database"); // the original can quote a setting, and Next.js logs what it gets
  });
  return <CountsView {...found} />;
}
