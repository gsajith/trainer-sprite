import { readFile } from "node:fs/promises";
import { pairFile, screensOpen } from "@/lib/pairs";

/** The example photos of /screens, on the dev server only. */
export async function GET(request: Request, { params }: { params: Promise<{ file: string[] }> }) {
  const file = screensOpen(request.headers) ? pairFile((await params).file) : null;
  const data = file && (await readFile(file).catch(() => null));
  if (!data) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "content-type": "image/jpeg" } });
}
