import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess, visitorKey } from "@/lib/access";
import { fromElsewhere } from "@/lib/generator";
import { take } from "@/lib/match-store";
import { checkedPhoto } from "@/lib/photo";
import { MAX_PHOTO_BYTES, type SpriteError, type SpriteReply } from "@/lib/sprite-api";
import { siteGenerator } from "@/lib/sprite-generator";
import { readUpTo } from "@/lib/upload";

// Seconds. The steps' own limits: 40 for the match, 200 for the drawing and 60 for the finish step.
export const maxDuration = 300;

// The access code is easy to share. 25 sprites cost about $2. Issue #11 replaces these with the free sprite.
const PER_VISITOR = { name: "sprite", most: 10, hours: 24 };
const IN_TOTAL = { name: "sprite", most: 25, hours: 24 };

const reply = (status: number, body: SpriteReply) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status: number, error: SpriteError) => reply(status, { error });
const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;

/** The body is the photo itself. It is held for this request, sent to the models and dropped: never stored, never logged (ADR 0002). */
export async function POST(request: Request) {
  const generate = siteGenerator();
  if (!generate) return fail(503, "unavailable");
  if (!hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) return fail(401, "locked");
  // Every sprite spends money, so only our own page may ask for one. Our page never sees this refusal.
  if (fromElsewhere(request.headers)) return fail(403, "unavailable");

  const file = await readUpTo(request, MAX_PHOTO_BYTES);
  if (!file) return fail(413, "too-large");
  const photo = await checkedPhoto(file);
  if (!photo) return fail(415, "not-a-photo");

  try {
    // Counted before the paid calls, never after (ADR 0003).
    const allowed = (await take(PER_VISITOR, visitorKey(request.headers))) && (await take(IN_TOTAL));
    if (!allowed) return fail(429, "too-many");
  } catch {
    console.error("sprite failed: no answer from the database");
    return fail(502, "failed");
  }

  const made = await generate(photo, "front");
  const problem = "problem" in made ? made.problem : null;
  console.log(`sprite: ${problem ?? "made"}, $${made.cost.toFixed(4)}`);
  if ("problem" in made) return fail(made.problem === "failed" ? 502 : 422, made.problem);
  return reply(200, { sprite: dataUrl(made.sprite), scaled: dataUrl(made.scaled) });
}
