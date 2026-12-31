import { isRunId, spritePicture } from "@/lib/runs";

/** A finished sprite's picture, for the box on the home page. Whoever knows the run's id may see it, as on the sprite's own page. */
export async function GET(_: Request, { params }: { params: Promise<{ run: string }> }) {
  const { run } = await params;
  try {
    const picture = isRunId(run) && (await spritePicture(run));
    if (!picture) return new Response(null, { status: 404 });
    // Kept for a short time and only by this browser, so that a deleted sprite doesn't stay.
    return new Response(new Uint8Array(picture), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=600", "X-Robots-Tag": "noindex" } });
  } catch {
    console.error("sprite picture failed: no answer from the database");
    return new Response(null, { status: 502 });
  }
}
