// The paid step on the deployed site: a photo to a raw picture. The work is in scripts/spike/draw.py, which
// api/draw.py runs as a Python function beside this site, with the prompts and calls of the local test flow.
import { DEFAULT_MODEL } from "./generate-api";
import { callPython } from "./python";
import { SafeError } from "./safe-error";

/**
 * Dollars. Refused means the provider won't draw this photo. raw is a PNG or a WebP. For a photo of "more" people comes how
 * many they are, counted from the photo.
 */
export type Drawn = { cost: number } & ({ raw: Buffer; people?: number } | { problem: "refused" | "failed" });

const MOST_SECONDS = 200; // the function's maxDuration in vercel.json
// The most the function's two calls can cost, as in scripts/spike/generate.py. It counts when no answer says.
export const MOST_COST = 0.105;
/** The same for five or more people, whose square picture is dearer: as in scripts/spike/large_group.py. */
export const MOST_LARGE_COST = 0.125;

/** The name in the database of the grey figure for a photo of several people. scripts/load-drawing-pictures.py stores it under the same one. */
export const ADULT = "adult";

/** How many people one picture shows, as long as the photo's check can count them. */
export type People = 1 | 2 | 3 | 4;

/** Throws only when nothing was sent. After that a failure is a problem with its cost, because it may have been paid for. The sheet and mannequin are base64 PNGs, and for a group photo the mannequin is the one named ADULT. "more" is five or more. */
export async function draw(photo: Buffer, pictures: { sheet: string; mannequin: string }, people: People | "more" = 1): Promise<Drawn> {
  const most = people === "more" ? MOST_LARGE_COST : MOST_COST;
  const body = Buffer.from(JSON.stringify({ model: DEFAULT_MODEL.trainer, photo: photo.toString("base64"), ...pictures, people }));
  try {
    const { status, reply } = await callPython("draw", body, MOST_SECONDS);
    const said = reply as { raw?: string; people?: number; error?: string; cost?: number } | null;
    if (status === 200 && said?.raw && said.cost !== undefined) {
      return { raw: Buffer.from(said.raw, "base64"), cost: said.cost, ...(said.people && { people: said.people }) };
    }
    // 401 and 503 come before any call to the provider.
    const cost = said?.cost ?? (status === 401 || status === 503 ? 0 : most);
    console.error(`draw: ${status} ${said?.error ?? "no answer"}`);
    return { problem: said?.error === "refused" ? "refused" : "failed", cost };
  } catch (error) {
    if (error instanceof SafeError) throw error;
    console.error("draw failed:", error instanceof Error ? error.name : "unknown");
    return { problem: "failed", cost: most };
  }
}
