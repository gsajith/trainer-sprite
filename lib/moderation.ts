// Asks OpenAI's moderation endpoint, through the AI gateway, whether a photo is safe. Server only: it reads the key.
import { SafeError } from "./safe-error";

/** The categories that end it. It also reports violence without gore, such as a boxing match, and that may pass. It doesn't look for hate symbols or children in pictures, so Jev is asked about those. */
const UNSAFE = ["sexual", "self-harm", "self-harm/intent", "self-harm/instructions", "violence/graphic"];

/** Whether the photo, a JPEG, shows something unsafe. Throws when that can't be told, so no photo passes unseen. */
export async function isUnsafe(photo: Buffer): Promise<boolean> {
  let categories: Record<string, unknown> | undefined;
  try {
    const response = await fetch("https://ai-gateway.vercel.sh/v1/moderations", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "omni-moderation-latest", // without "openai/" in front, which the gateway doesn't know here
        input: [{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${photo.toString("base64")}` } }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new SafeError(`the safety check answered ${response.status}`);
    categories = ((await response.json()) as { results?: { categories?: Record<string, unknown> }[] }).results?.[0]?.categories;
  } catch (error) {
    // Any other error can quote the key, a header or the reply.
    throw error instanceof SafeError ? error : new SafeError(`the safety check failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
  if (!categories || UNSAFE.some((name) => typeof categories[name] !== "boolean")) throw new SafeError("the safety check left out an answer");
  return UNSAFE.some((name) => categories[name]);
}
