import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { canBuy } from "@/lib/credits";
import { guestCredits, whoIsHere } from "../who";
import { Coins } from "./coins";

export const metadata: Metadata = { title: "Buy more coins" };

/** Every pack, for members and guests. While nothing is for sale it leads to the home page. */
export default async function CoinsPage() {
  const account = await whoIsHere();
  if (!canBuy() || !account) redirect("/");
  return <Coins account={account} credits={account === "guest" ? await guestCredits() : account.credits} />;
}
