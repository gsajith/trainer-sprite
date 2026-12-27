import { cookies } from "next/headers";
import { ACCESS_COOKIE, browserKey, hasAccess, VISITOR_COOKIE } from "@/lib/access";
import { newestRun } from "@/lib/runs";
import { siteGenerator } from "@/lib/sprite-generator";
import { Unlock } from "./match/unlock";
import { SpriteMaker } from "./sprite-maker";

export default async function Home() {
  const jar = await cookies(); // read first, so the page is never built ahead with the build's settings
  return (
    <main>
      <h1>trainer-sprite</h1>
      {!siteGenerator() ? (
        <p>Sprites aren&apos;t available yet.</p>
      ) : hasAccess(jar.get(ACCESS_COOKIE)?.value) ? (
        <SpriteMaker last={await lastRun(jar.get(VISITOR_COOKIE)?.value)} />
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
