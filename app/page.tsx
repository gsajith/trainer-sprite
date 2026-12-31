import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { browserKey, freeSpriteKey, VISITOR_COOKIE } from "@/lib/access";
import { canSignIn } from "@/lib/auth/auth";
import { creatureSource } from "@/lib/creatures";
import { canBuy } from "@/lib/credits";
import { groupsOn } from "@/lib/groups";
import { rowPairs } from "@/lib/pairs";
import { hasFreeSprite, ownSprites } from "@/lib/runs";
import { mostFor, siteGenerator } from "@/lib/sprite-generator";
import { Lineup } from "./lineup/lineup";
import { SpriteMaker } from "./sprite-maker";
import { guestCredits, signedIn, whoIsHere } from "./who";

// The home page's own title and description, which shared links show too. Other pages keep theirs (app/layout.tsx for one with none).
export const metadata: Metadata = {
  title: "SpriteBooth: turn a photo into a pixel sprite of you",
  description: "Upload a photo and get back a pixel art sprite of you, ready to save and share.",
};

export default async function Home() {
  const jar = await cookies(); // read first, so the page is never built ahead with the build's settings
  const request = await headers();
  // These people's photos may not be public, so only a dev server with PAIRS_FOLDER has them.
  const pairs = await rowPairs(request);
  if (!siteGenerator()) return <Lineup pairs={pairs} you={{}} title="Sprites aren't available yet" />;
  const browser = jar.get(VISITOR_COOKIE)?.value;
  const whose = [freeSpriteKey(browser ?? "", request), browser && browserKey(browser)] as const;
  const [sprites, account, asGuest, free] = await Promise.all([
    mine(browser),
    whoIsHere(),
    guestCredits(),
    hasFreeSprite(...whose).catch(() => undefined),
  ]);
  const credits = typeof account === "object" ? account.credits : asGuest;
  // Both are unknown when the database doesn't answer, so the page promises nothing.
  // What is left of the day's cap can be enough for one person's free sprite and too little for a large group's. Then the group
  // uses a coin, and the start still takes the free sprite for a smaller photo.
  const freeForAll = credits && free && groupsOn() ? await hasFreeSprite(...whose, mostFor("more")).catch(() => undefined) : free;
  const usesCredit = !!credits && freeForAll === false;
  const left = credits === undefined || free === undefined ? undefined : credits + (free ? 1 : 0);
  return <SpriteMaker pairs={pairs} sprites={sprites} account={account} credits={credits} usesCredit={usesCredit} left={left} forSale={canBuy() && canSignIn()} groups={groupsOn()} creatures={creatureSource()} />;
}

/** For the box under the machine. Without an answer from the database the page still works. */
async function mine(browser: string | undefined) {
  try {
    const who = canSignIn() ? await signedIn() : null;
    return await ownSprites(browser && browserKey(browser), who?.id);
  } catch {
    console.error("sprites not shown: no answer from the database");
    return [];
  }
}
