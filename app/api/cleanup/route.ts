import { readFile } from "node:fs/promises";
import { cleaned, findPicture, isMode, rawFile, rawPictures, saveFavourite } from "@/lib/cleanup";
import { readSettings } from "@/lib/cleanup-steps";
import { spriteFolder } from "@/lib/generator";

const headers = { "Cache-Control": "no-store" };
const refuse = (status: number, error: string) => Response.json({ error }, { status, headers });
const gone = () => new Response(null, { status: 404 });
const fromElsewhere = (request: Request) => URL.parse(request.headers.get("origin") ?? "")?.host !== request.headers.get("host");

/** The list of saved raw pictures, or with ?picture= the picture itself. */
export async function GET(request: Request) {
  if (!spriteFolder()) return gone();
  const id = new URL(request.url).searchParams.get("picture");
  if (id === null) return Response.json(await rawPictures(), { headers });
  const picture = await findPicture(id);
  if (!picture) return gone();
  // A saved picture never changes, and the list shows hundreds.
  return new Response(new Uint8Array(await readFile(rawFile(picture))), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" } });
}

/** One picture through the steps in the body. It runs a script on this computer and costs nothing. */
export async function POST(request: Request) {
  if (!spriteFolder()) return gone();
  if (fromElsewhere(request)) return refuse(403, "Only this page can run the cleanup.");
  const body = (await request.json().catch(() => null)) as { picture?: unknown; settings?: unknown } | null;
  const picture = typeof body?.picture === "string" && (await findPicture(body.picture));
  if (!picture) return refuse(404, "That picture isn't in the sprite folder any more. Refresh the list.");
  const settings = readSettings(body?.settings, picture.kind);
  if (typeof settings === "string") return refuse(400, settings);
  try {
    return Response.json(await cleaned(picture, settings, request.signal), { headers });
  } catch (error) {
    if (!request.signal.aborted) console.error("cleanup failed:", error instanceof Error ? error.message : "unknown");
    return refuse(500, "The cleanup stopped on this picture with these steps. Switch the last one back.");
  }
}

/** Saves the settings in the body as the favourite of its sprite type, over the last one. */
export async function PUT(request: Request) {
  if (!spriteFolder()) return gone();
  if (fromElsewhere(request)) return refuse(403, "Only this page can save a favourite.");
  const body = (await request.json().catch(() => null)) as { kind?: unknown; settings?: unknown } | null;
  if (typeof body?.kind !== "string" || !isMode(body.kind)) return refuse(400, "There is no such sprite type.");
  const settings = readSettings(body.settings, body.kind);
  if (typeof settings === "string") return refuse(400, settings);
  await saveFavourite(body.kind, settings);
  return Response.json(settings, { headers });
}
