import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess } from "@/lib/access";
import { siteGenerator } from "@/lib/sprite-generator";
import { Unlock } from "./match/unlock";
import { SpriteMaker } from "./sprite-maker";

export default async function Home() {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value; // read first, so the page is never built ahead with the build's settings
  return (
    <main>
      <h1>trainer-sprite</h1>
      {!siteGenerator() ? <p>Sprites aren&apos;t available yet.</p> : hasAccess(token) ? <SpriteMaker /> : <Unlock />}
    </main>
  );
}
