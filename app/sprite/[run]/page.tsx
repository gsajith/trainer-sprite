import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { signedIn, whoCanMake } from "@/app/who";
import { browserKey, VISITOR_COOKIE } from "@/lib/access";
import { creatureSource } from "@/lib/creatures";
import { findSprite, isRunId } from "@/lib/runs";
import { SafeError } from "@/lib/safe-error";
import { SpriteView } from "./sprite-view";

// Said here too, because the rest of the site drops it at launch and these pages never do.
export const metadata: Metadata = { title: "Sprite", robots: { index: false, follow: false } };

/** One sprite, from when it is made on. Whoever has its address may see it, and the address can't be guessed. */
export default async function SpritePage({ params }: { params: Promise<{ run: string }> }) {
  const { run } = await params;
  const browser = (await cookies()).get(VISITOR_COOKIE)?.value;
  const silent = () => {
    throw new SafeError("sprite page: no answer from the database"); // the original can quote a setting, and Next.js logs what it gets
  };
  if (!isRunId(run)) notFound();
  const found = await findSprite(run, browser && browserKey(browser), (await signedIn())?.id).catch(silent);
  if (!found) notFound();
  const { account, left } = await whoCanMake();
  return <SpriteView key={run} run={run} {...found} creatures={creatureSource()} account={account} left={found.mine ? left : undefined} />;
}
