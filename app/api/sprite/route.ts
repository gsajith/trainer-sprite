import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { cookies } from "next/headers";
import { after } from "next/server";
import { browserKey, freeSpriteKey, VISITOR_COOKIE } from "@/lib/access";
import { member } from "@/lib/auth/auth";
import { fingerprint } from "@/lib/fingerprint";
import { note, type SpriteEnd } from "@/lib/attempts";
import { photoVerdict } from "@/lib/checked";
import { fromElsewhere } from "@/lib/generator";
import { groupsOn } from "@/lib/groups";
import { guestKey, visitorCookieSettings } from "@/lib/guest";
import { type Health, tell } from "@/lib/health";
import { JevError } from "@/lib/jev";
import { type Limit, take, waitFor } from "@/lib/match-store";
import { checkedPhoto, cropTo } from "@/lib/photo";
import { FLAWS } from "@/lib/photo-check";
import { beforeStart, endRun, findRun, isRunId, startRun } from "@/lib/runs";
import { SafeError } from "@/lib/safe-error";
import { MAX_PHOTO_BYTES, type SpriteError, type SpriteReply } from "@/lib/sprite-api";
import { type Made, mostFor, siteGenerator } from "@/lib/sprite-generator";
import { readUpTo } from "@/lib/upload";

// Seconds, and it covers the drawing after the reply. The steps' own limits: 20 for the photo's check, 20 for the
// match, which a group doesn't have, 200 for the drawing and 60 for the finish step. lib/runs.ts counts on it to tell when a drawing's server has stopped.
export const maxDuration = 300;

/** Photos that an address can send, whatever comes of them. Far more than the drawings and checks it can get, because people share one. */
const SENDS: Limit = { name: "send-address-hour", most: 300, hours: 1 };

const reply = (status: number, body: SpriteReply) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, error: SpriteError) => reply(status, { error });

/**
 * Checks the photo, starts a drawing and replies. The page asks GET how it goes, so leaving the page loses nothing.
 * The body is the photo itself. It is held until its drawing ends, sent to the models and dropped: never stored, never logged (ADR 0002).
 */
export async function POST(request: Request) {
  const response = await start(request);
  const { status } = response;
  if (status >= 400) {
    noteSprite(request, status === 415 || status === 422 ? "refused" : "failed");
    const { error } = (await response.clone().json()) as { error: SpriteError };
    const health = UNDRAWN[`${status} ${error}`];
    if (health) tell(health);
  }
  return response;
}

/** What each reply without a drawing says about the site. Those that only a page of somebody else gets, 400 and 403 "unavailable", say nothing. */
const UNDRAWN: Partial<Record<`${number} ${SpriteError}`, Health>> = {
  "413 too-large": { event: "drawing refused", by: "too large" },
  "415 not-a-photo": { event: "drawing refused", by: "not a photo" },
  "422 refused": { event: "drawing refused", by: "check" },
  "502 failed": { event: "drawing failed", at: "database" },
  "502 unchecked": { event: "drawing failed", at: "check" },
  "503 unavailable": { event: "drawing failed", at: "settings" },
  "403 free-used": { event: "turned away", limit: "free sprite used" },
  "429 photo-limit": { event: "turned away", limit: "photo limit" },
  "429 too-many": { event: "turned away", limit: "daily cap" },
  "429 too-many-failed": { event: "turned away", limit: "failed drawings" },
};

/** How a drawing ended that ran, from the visitor's press to the sprite. */
function ended(made: Made, paid: boolean | undefined, began: number): Health {
  const spent = { paid, seconds: Math.round((performance.now() - began) / 1000), cost: Number(made.cost.toFixed(4)) };
  if (!("problem" in made)) return { event: "drawing made", ...spent };
  if (made.problem === "refused") return { event: "drawing refused", by: "drawing", ...spent };
  return { event: "drawing failed", at: made.at ?? "drawing", ...spent };
}

/** How the sprite of somebody who has just paid ended. The page sends their attempt along with the photo that was chosen before (lib/attempts.ts). */
const noteSprite = (request: Request, detail: SpriteEnd) => note(request.headers.get("x-attempt"), [{ stage: "sprite", detail }], "confirmed");

async function start(request: Request): Promise<Response> {
  const began = performance.now();
  const generate = siteGenerator();
  if (!generate) return fail(503, "unavailable");
  const jar = await cookies();
  // Every sprite spends money, so only our own page may ask for one. Our page never sees this refusal.
  if (fromElsewhere(request.headers)) return fail(403, "unavailable");
  const run = request.headers.get("x-run") ?? "";
  if (!isRunId(run)) return fail(400, "failed");

  let browser = jar.get(VISITOR_COOKIE)?.value;
  // Cleared since the page was opened, or blocked. A browser that blocks it is a new one each time, so its address and the daily cap bound it.
  if (!browser) jar.set(VISITOR_COOKIE, (browser = randomUUID()), visitorCookieSettings());
  const address = freeSpriteKey(browser, request.headers);
  // Before the photo is read, because reading one takes work even when nothing comes of it.
  try {
    if (!(await take(SENDS, address))) return reply(429, { error: "photo-limit", wait: await waitFor(SENDS, address) });
  } catch {
    return silent();
  }

  const file = await readUpTo(request, MAX_PHOTO_BYTES);
  if (!file) return fail(413, "too-large");
  const photo = await checkedPhoto(file);
  if (!photo) return fail(415, "not-a-photo");

  const visitor = browserKey(browser);
  const print = fingerprint(file, visitor); // of the file as sent, because a new version of sharp can change our copy
  const again = request.headers.get("x-again") === "1"; // a new drawing, whatever is saved
  const anyway = request.headers.get("x-anyway") === "1"; // the visitor has seen the warnings and goes on

  try {
    const owner = await member(request.headers);
    const holders = [owner?.id, guestKey(jar)].filter((holder) => holder !== undefined);
    const wanted = [run, visitor, address, print, owner?.id, holders] as const;
    const early = await beforeStart(...wanted, again);
    if (early) return instead(early, request);

    // Before the free sprite or credit is taken, so a photo that is turned away never holds one.
    const answer = await photoVerdict(photo, print, request.headers.get("x-checked"), { browser: visitor, address, holders }).catch(unchecked);
    if (answer instanceof Response) return answer;
    if (!("verdict" in answer)) return reply(429, { error: "photo-limit", wait: answer.wait });
    const { verdict, checked } = answer;
    // Neither reply says what was found, so nobody can try out what passes.
    if ("refused" in verdict) return reply(422, { error: "refused", checked });
    if (verdict.flaws.length && !anyway) return reply(200, { warning: FLAWS[verdict.flaws[0]], checked });

    // Takes the free sprite and its share of the daily cap, or a credit, before the paid calls, never after (ADR 0003).
    const most = mostFor(verdict.people);
    const other = await startRun(...wanted, most, again);
    if (other) return instead(other, request);

    const oneOfSeveral = verdict.people !== "1" && !groupsOn();
    after(async () => {
      // The run has to end whatever happens here, so a place in the photo that makes no sense isn't cut out.
      const one = oneOfSeveral && verdict.person && (await cropTo(photo, verdict.person).catch(() => undefined));
      const made = await generate(one || photo, "front", verdict.people);
      console.log(`sprite: ${"problem" in made ? made.problem : "made"}, $${made.cost.toFixed(4)}`);
      noteSprite(request, "problem" in made ? made.problem : "made");
      const kept = await keep(run, made, print, most);
      if (kept) tell(ended(made, kept.paid, began)); // else lib/runs.ts tells of it, once it finds a drawing that never ended
    });
    return reply(202, { run, state: "running", person: verdict.person, checked });
  } catch {
    return silent();
  }
}

function silent(): Response {
  console.error("sprite failed: no answer from the database");
  return fail(502, "failed");
}

/** The reply when there is another answer than a new drawing. */
function instead(answer: NonNullable<Awaited<ReturnType<typeof startRun>>>, request: Request): Response {
  if (typeof answer === "object") {
    if (answer.state === "done") noteSprite(request, "made"); // the saved one of this photo
    return reply(200, answer);
  }
  return fail(answer === "free-used" ? 403 : 429, answer);
}

/** Without a check nothing is drawn. */
function unchecked(error: unknown): Response {
  // Other errors can quote a setting that was pasted in wrongly, so only their kind is logged.
  console.error("check failed:", error instanceof SafeError ? error.message : error instanceof Error ? error.name : "unknown");
  // Jev refused the photo itself, so sending it again won't help.
  if (error instanceof JevError && (error.status === 400 || error.status === 413)) return fail(415, "not-a-photo");
  return fail(502, "unchecked");
}

/** How a run is going. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("run") ?? "";
  try {
    const run = isRunId(id) && (await findRun(id));
    return run ? reply(200, run) : fail(404, "failed");
  } catch {
    console.error("sprite status failed: no answer from the database");
    return fail(502, "failed");
  }
}

/** The sprite is paid for by now, so a database that doesn't answer gets two more tries. Undefined when none worked. */
async function keep(run: string, made: Made, print: string, most: number): Promise<{ paid?: boolean } | undefined> {
  for (const wait of [0, 1000, 5000]) {
    await sleep(wait);
    try {
      return { paid: await endRun(run, made, print, most) };
    } catch {}
  }
  console.error("sprite lost: no answer from the database");
}
