import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Lineup } from "@/app/lineup/lineup";
import { Unlock } from "@/app/unlock";
import { whoIsHere } from "@/app/who";
import { ACCESS_COOKIE, browserKey, hasAccess, VISITOR_COOKIE } from "@/lib/access";
import { creatureSource } from "@/lib/creatures";
import { findRun, findSprite, isRunId } from "@/lib/runs";
import { SafeError } from "@/lib/safe-error";
import { Drawing } from "./drawing";
import { SpriteView } from "./sprite-view";

// Said here too, because the rest of the site drops it at launch and these pages never do.
export const metadata: Metadata = { title: "Sprite", robots: { index: false, follow: false } };

/** One sprite, or that it is still being drawn. Whoever has its address may see it, and the address can't be guessed. Until the site opens, they also need the access code. */
export default async function SpritePage({ params }: { params: Promise<{ run: string }> }) {
  const { run } = await params;
  const jar = await cookies();
  if (!hasAccess(jar.get(ACCESS_COOKIE)?.value)) {
    return (
      <Lineup title="A sprite is waiting here">
        <Unlock />
      </Lineup>
    );
  }
  const browser = jar.get(VISITOR_COOKIE)?.value;
  const silent = () => {
    throw new SafeError("sprite page: no answer from the database"); // the original can quote a setting, and Next.js logs what it gets
  };
  if (!isRunId(run)) notFound();
  const found = await findSprite(run, browser && browserKey(browser)).catch(silent);
  if (!found) {
    if ((await findRun(run).catch(silent))?.state === "running") return <Drawing />;
    notFound();
  }
  return <SpriteView run={run} {...found} creatures={creatureSource()} account={await whoIsHere()} />;
}
