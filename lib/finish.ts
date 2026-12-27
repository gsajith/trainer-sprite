// The finish step on the deployed site: a raw picture from a model to a trainer sprite. The work is in
// scripts/spike/finish.py, which api/finish.py runs as a Python function beside this site.
import { finishToken } from "./access";
import { SafeError } from "./safe-error";

/** Both are PNGs: the sprite at its own size, and a copy of 1024 pixels square with hard edges. */
export type Finished = {
  sprite: Buffer;
  scaled: Buffer;
  figure: [columns: number, rows: number];
  /** Set when the figure is outside the usual limits, such as someone crouching. The sprite is whole, so the caller decides. */
  problem: "height" | "proportions" | null;
};

/** Another cleanup held the function too long. Nothing is wrong with this picture, so sending it again can work. */
export class FinishBusy extends SafeError {}

const MAX_RAW_BYTES = 4_500_000; // Vercel turns away a larger request
const MAX_MS = 60_000; // the function's maxDuration in vercel.json

/** Throws when this picture can't become a sprite, and FinishBusy when a later try can work. Only on Vercel: `next dev` runs no Python function. */
export async function finish(raw: Buffer): Promise<Finished> {
  if (raw.length > MAX_RAW_BYTES) throw new SafeError("finish: the raw picture is too large to send");
  // The production address is public. A deployment's own address asks for a Vercel login.
  const response = await fetch(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/api/finish`, {
    method: "POST",
    headers: { Authorization: `Bearer ${finishToken()}`, "Content-Type": "application/octet-stream" },
    body: new Uint8Array(raw),
    signal: AbortSignal.timeout(MAX_MS),
    redirect: "error", // never carry the key to another address
  });
  const reply = (await response.json().catch(() => null)) as { error?: string; sprite: string; scaled: string; figure: Finished["figure"]; problem: Finished["problem"] } | null;
  if (response.status === 503) throw new FinishBusy("finish: busy, try again");
  if (!response.ok || !reply) throw new SafeError(`finish: ${response.status} ${reply?.error ?? "no answer"}`);
  return { sprite: Buffer.from(reply.sprite, "base64"), scaled: Buffer.from(reply.scaled, "base64"), figure: reply.figure, problem: reply.problem };
}
