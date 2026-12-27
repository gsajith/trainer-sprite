import { cookies, headers } from "next/headers";
import { ACCESS_COOKIE, browserKey, hasAccess, VISITOR_COOKIE } from "@/lib/access";
import { canSignIn, member } from "@/lib/auth/auth";
import { canBuy, creditBalance } from "@/lib/credits";
import { newestRun } from "@/lib/runs";
import { siteGenerator } from "@/lib/sprite-generator";
import { Unlock } from "./match/unlock";
import { SpriteMaker } from "./sprite-maker";

export default async function Home() {
  const jar = await cookies(); // read first, so the page is never built ahead with the build's settings
  const open = siteGenerator() && hasAccess(jar.get(ACCESS_COOKIE)?.value);
  const [last, spendable] = open ? await Promise.all([lastRun(jar.get(VISITOR_COOKIE)?.value), credits()]) : [undefined, null];
  return (
    <main>
      <h1>trainer-sprite</h1>
      {!siteGenerator() ? (
        <p>Sprites aren&apos;t available yet.</p>
      ) : open ? (
        <SpriteMaker last={last} credits={spendable} forSale={canBuy() && canSignIn()} />
      ) : (
        <Unlock />
      )}
    </main>
  );
}

/** What this browser started last, so a reload shows it. Without an answer from the database the page still works. */
async function lastRun(browser: string | undefined) {
  if (!browser) return undefined;
  return newestRun(browserKey(browser)).catch(() => {
    console.error("last run not shown: no answer from the database");
    return undefined;
  });
}

/** What a member can spend, null for a guest. 0 when the database doesn't answer, so the page promises nothing. */
async function credits() {
  const who = await member(await headers());
  return who && creditBalance(who.id).catch(() => 0); // the header logs it
}
