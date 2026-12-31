import type { Metadata } from "next";
import { headers } from "next/headers";
import { canSignIn } from "@/lib/auth/auth";
import { creatureSource } from "@/lib/creatures";
import { canBuy } from "@/lib/credits";
import { groupsOn } from "@/lib/groups";
import { rowPairs } from "@/lib/pairs";
import { siteGenerator } from "@/lib/sprite-generator";
import { Lineup } from "./lineup/lineup";
import { SpriteMaker } from "./sprite-maker";
import { spritesHere, whoCanMake } from "./who";

// The home page's own title and description, which shared links show too. Other pages keep theirs (app/layout.tsx for one with none).
export const metadata: Metadata = {
  title: "SpriteBooth: turn a photo into a pixel sprite of you",
  description: "Upload a photo and get a pixel art sprite of you in about 30 seconds. Your first one is free, with no sign-in.",
};

export default async function Home() {
  const request = await headers(); // read first, so the page is never built ahead with the build's settings
  // These people's photos may not be public, so only a dev server with PAIRS_FOLDER has them.
  const pairs = await rowPairs(request);
  if (!siteGenerator()) return <Lineup pairs={pairs} you={{}} title="Sprites aren't available yet" />;
  const [sprites, { account, credits, left }] = await Promise.all([spritesHere(), whoCanMake()]);
  return <SpriteMaker sprites={sprites} account={account} credits={credits} left={left} forSale={canBuy() && canSignIn()} groups={groupsOn()} creatures={creatureSource()} />;
}
