import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess, isSetUp, visitorKey } from "@/lib/access";
import { JevError } from "@/lib/jev";
import { isVersion, MAX_UPLOAD_BYTES, type MatchError, type MatchReply } from "@/lib/match-api";
import { shownSprites, take } from "@/lib/match-store";
import { MATCHERS } from "@/lib/matchers";
import { SafeError } from "@/lib/safe-error";

// Each version run on a photo uses one, so this is 15 photos through all four.
const PER_VISITOR = { name: "match", most: 60, hours: 1 };
// The access code is easy to share, so this caps what everyone together can spend.
const IN_TOTAL = { name: "match", most: 500, hours: 24 };

const fail = (status: number, error: MatchError) => Response.json({ error }, { status });

/** The body is the photo itself. It is held for this request, sent to Jev and dropped: never stored, never logged. */
export async function POST(request: Request) {
  if (!isSetUp()) return fail(503, "unavailable");
  if (!hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) return fail(401, "locked");

  const asked = new URL(request.url).searchParams.get("version");
  const version = isVersion(asked) ? asked : "a";
  const photo = await readUpTo(request, MAX_UPLOAD_BYTES);
  if (!photo) return fail(413, "too-large");
  const format = pictureFormat(photo);
  if (!format) return fail(415, "not-a-photo");

  try {
    // Counted before the paid call, never after (ADR 0003).
    const allowed = (await take(PER_VISITOR, visitorKey(request.headers))) && (await take(IN_TOTAL));
    if (!allowed) return fail(429, "too-many");

    const start = performance.now();
    const { matches, dollars } = await MATCHERS[version]({ format, base64: photo.toString("base64") });
    const seconds = (performance.now() - start) / 1000;

    const best = matches.slice(0, 3);
    const pictures = await shownSprites(best.map(({ id }) => id));
    const reply: MatchReply = {
      matches: best.map(({ id, pick, alike, reasons }) => {
        const png = pictures.get(id);
        if (!png) throw new SafeError(`sprite ${id} is missing from the database`);
        const sprite = `data:image/png;base64,${png}`;
        return { id, pick: Math.round(100 * pick), alike: Math.round(alike), reasons, sprite };
      }),
      dollars,
      seconds,
    };
    return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Other errors can quote a setting that was pasted in wrongly, so only their kind is logged.
    console.error("match failed:", error instanceof SafeError ? error.message : error instanceof Error ? error.name : "unknown");
    // Jev refused the photo itself, so sending it again won't help.
    if (error instanceof JevError && (error.status === 400 || error.status === 413)) return fail(422, "not-a-photo");
    return fail(502, "failed");
  }
}

/** The body, or null as soon as it passes the limit. Content-Length alone can be missing or wrong. */
async function readUpTo(request: Request, limit: number): Promise<Buffer | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Reads the file's first bytes, because its declared type can say anything. */
function pictureFormat(file: Buffer): "jpeg" | "png" | null {
  if (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpeg";
  if (file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  return null;
}
