import { setTimeout as sleep } from "node:timers/promises";
import { cookies } from "next/headers";
import { after } from "next/server";
import { ACCESS_COOKIE, browserKey, freeSpriteKey, hasAccess, VISITOR_COOKIE } from "@/lib/access";
import { member } from "@/lib/auth/auth";
import { fingerprint } from "@/lib/fingerprint";
import { fromElsewhere } from "@/lib/generator";
import { guestKey } from "@/lib/guest";
import { checkedPhoto } from "@/lib/photo";
import { endRun, findRun, isRunId, startRun } from "@/lib/runs";
import { MAX_PHOTO_BYTES, type SpriteError, type SpriteReply } from "@/lib/sprite-api";
import { type Made, siteGenerator } from "@/lib/sprite-generator";
import { readUpTo } from "@/lib/upload";

// Seconds, and it covers the drawing after the reply. The steps' own limits: 40 for the match, 200 for the
// drawing and 60 for the finish step. lib/runs.ts counts on it to tell when a drawing's server has stopped.
export const maxDuration = 300;

const reply = (status: number, body: SpriteReply) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, error: SpriteError) => reply(status, { error });

/**
 * Starts a drawing and replies at once. The page asks GET how it goes, so leaving the page loses nothing.
 * The body is the photo itself. It is held until its drawing ends, sent to the models and dropped: never stored, never logged (ADR 0002).
 */
export async function POST(request: Request) {
  const generate = siteGenerator();
  if (!generate) return fail(503, "unavailable");
  const jar = await cookies();
  const browser = jar.get(VISITOR_COOKIE)?.value;
  if (!hasAccess(jar.get(ACCESS_COOKIE)?.value) || !browser) return fail(401, "locked");
  // Every sprite spends money, so only our own page may ask for one. Our page never sees this refusal.
  if (fromElsewhere(request.headers)) return fail(403, "unavailable");
  const run = request.headers.get("x-run") ?? "";
  if (!isRunId(run)) return fail(400, "failed");

  const file = await readUpTo(request, MAX_PHOTO_BYTES);
  if (!file) return fail(413, "too-large");
  const photo = await checkedPhoto(file);
  if (!photo) return fail(415, "not-a-photo");

  const visitor = browserKey(browser);
  const print = fingerprint(file, visitor); // of the file as sent, because a new version of sharp can change our copy
  const again = request.headers.get("x-again") === "1"; // a new drawing, whatever is saved
  const mayPay = request.headers.get("x-credit") === "1"; // the next coin was a credit when the key was pressed

  try {
    // Takes the free sprite and its share of the daily cap, or a credit, before the paid calls, never after (ADR 0003).
    const owner = await member(request.headers);
    const payers = mayPay ? [owner?.id, guestKey(jar)].filter((payer) => payer !== undefined) : [];
    const instead = await startRun(run, visitor, freeSpriteKey(browser, request.headers), again ? undefined : print, owner?.id, payers);
    if (instead === "free-used") return fail(403, instead);
    if (instead === "too-many" || instead === "too-many-failed") return fail(429, instead);
    if (instead) return reply(200, instead);
  } catch {
    console.error("sprite failed: no answer from the database");
    return fail(502, "failed");
  }

  after(async () => {
    const made = await generate(photo, "front");
    console.log(`sprite: ${"problem" in made ? made.problem : "made"}, $${made.cost.toFixed(4)}`);
    await keep(run, made, print);
  });
  return reply(202, { run, state: "running" });
}

/** How a run is going. */
export async function GET(request: Request) {
  if (!hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) return fail(401, "locked");
  const id = new URL(request.url).searchParams.get("run") ?? "";
  try {
    const run = isRunId(id) && (await findRun(id));
    return run ? reply(200, run) : fail(404, "failed");
  } catch {
    console.error("sprite status failed: no answer from the database");
    return fail(502, "failed");
  }
}

/** The sprite is paid for by now, so a database that doesn't answer gets two more tries. */
async function keep(run: string, made: Made, print: string) {
  for (const wait of [0, 1000, 5000]) {
    await sleep(wait);
    try {
      return await endRun(run, made, print);
    } catch {}
  }
  console.error("sprite lost: no answer from the database");
}
