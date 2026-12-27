import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Lineup } from "@/app/lineup/lineup";
import { Unlock } from "@/app/unlock";
import { ACCESS_COOKIE, hasAccess } from "@/lib/access";
import { spriteFolder } from "@/lib/generator";
import { Matcher } from "./matcher";

export const metadata: Metadata = { title: "Match" };

// Private for now: nothing on the public pages links here.
export default async function MatchPage() {
  const open = hasAccess((await cookies()).get(ACCESS_COOKIE)?.value);
  if (!open)
    return (
      <Lineup title="Match">
        <Unlock />
      </Lineup>
    );
  return (
    <main>
      <h1>Match</h1>
      <Matcher saves={!!spriteFolder()} />
    </main>
  );
}
