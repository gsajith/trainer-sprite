import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess, isSetUp, visitorKey } from "@/lib/access";
import { earlier, fromElsewhere, mannequinPicture, money, spriteFolder } from "@/lib/generator";
import { JevError } from "@/lib/jev";
import { MAX_UPLOAD_BYTES, type MatchError, type MatchReply, type MatchResult } from "@/lib/match-api";
import { shownSprites, take } from "@/lib/match-store";
import { findMatches } from "@/lib/matcher";
import { SafeError } from "@/lib/safe-error";
import { pictureFormat, readUpTo } from "@/lib/upload";

const PER_VISITOR = { name: "match", most: 20, hours: 1 };
// The access code is easy to share, so this caps what everyone together can spend.
const IN_TOTAL = { name: "match", most: 500, hours: 24 };

const fail = (status: number, error: MatchError) => Response.json({ error }, { status });

/**
 * The body is the photo itself. It is held for this request, sent to Jev and dropped: never stored, never logged.
 * The local test flow saves photos, in app/api/generate.
 */
export async function POST(request: Request) {
  if (!isSetUp()) return fail(503, "unavailable");
  if (!hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) return fail(401, "locked");
  // Every match spends money, so only our own page may ask for one. Our page never sees this refusal.
  if (fromElsewhere(request.headers)) return fail(403, "unavailable");

  const photo = await readUpTo(request, MAX_UPLOAD_BYTES);
  if (!photo) return fail(413, "too-large");
  const format = pictureFormat(photo);
  if (!format) return fail(415, "not-a-photo");

  try {
    // Counted before the paid calls, never after (ADR 0003).
    const allowed = (await take(PER_VISITOR, visitorKey(request.headers))) && (await take(IN_TOTAL));
    if (!allowed) return fail(429, "too-many");

    const best = (await findMatches({ format, base64: photo.toString("base64") })).slice(0, 3);
    const pictures = await shownSprites(best.map(({ id }) => id));
    const matches: MatchResult[] = best.map(({ id, pick, alike, reasons }) => {
      const png = pictures.get(id);
      if (!png) throw new SafeError(`sprite ${id} is missing from the database`);
      const sprite = `data:image/png;base64,${png}`;
      return { id, pick: Math.round(100 * pick), alike: Math.round(alike), reasons, sprite };
    });
    const reply: MatchReply = { matches };
    if (spriteFolder()) {
      const greys = await Promise.all(best.map(({ id }) => mannequinPicture(id)));
      reply.matches = matches.map((match, i) => ({ ...match, mannequin: greys[i] ?? undefined }));
      reply.testFlow = { earlier: await earlier(photo), ...(await money()) };
    }
    return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Other errors can quote a setting that was pasted in wrongly, so only their kind is logged.
    console.error("match failed:", error instanceof SafeError ? error.message : error instanceof Error ? error.name : "unknown");
    // Jev refused the photo itself, so sending it again won't help.
    if (error instanceof JevError && (error.status === 400 || error.status === 413)) return fail(422, "not-a-photo");
    return fail(502, "failed");
  }
}
