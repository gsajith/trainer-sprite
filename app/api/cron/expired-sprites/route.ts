import { createHash, timingSafeEqual } from "node:crypto";
import { deleteExpiredSignIns } from "@/lib/auth/expired";
import { deleteExpired, keptByDatabase } from "@/lib/runs";

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Whether Vercel's cron sent it, which shows CRON_SECRET. Nobody passes while that is unset. */
function fromCron(headers: Headers): boolean {
  const secret = process.env.CRON_SECRET;
  // Compared as digests, so the time it takes says nothing about the secret.
  return !!secret && timingSafeEqual(digest(headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}

/** The daily job (vercel.json): deletes guests' sprites after 30 days, with their fingerprints, and failed runs after a day. An account's sprites stay, and it fails if its rule says otherwise. It also forgets addresses within 90 days, and deletes expired sign-ins. */
export async function GET(request: Request) {
  if (!fromCron(request.headers)) return new Response(null, { status: 401 });
  try {
    console.log(`expired sprites: ${await deleteExpired()} runs emptied`);
    const kept = await keptByDatabase();
    await deleteExpiredSignIns();
    if (kept) {
      console.error(`daily job: the rule in lib/runs.ts would empty ${kept} account sprites, the database kept them`);
      return new Response(null, { status: 500 }); // the rest is done, but Vercel lists the run as failed
    }
    return new Response(null, { status: 200 });
  } catch {
    console.error("daily job failed: no answer from the database");
    return new Response(null, { status: 500 }); // Vercel lists the run as failed
  }
}
