import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess } from "@/lib/access";
import { spriteFolder } from "@/lib/generator";
import { Matcher } from "./matcher";
import { Unlock } from "./unlock";

export const metadata: Metadata = { title: "Match" };

// Private for now: nothing on the public pages links here.
export default async function MatchPage() {
  const open = hasAccess((await cookies()).get(ACCESS_COOKIE)?.value);
  return (
    <main>
      <h1>Match</h1>
      {open ? <Matcher saves={!!spriteFolder()} /> : <Unlock />}
    </main>
  );
}
