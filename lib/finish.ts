// The finish step on the deployed site: a raw picture from a model to a trainer sprite. The work is in
// scripts/spike/finish.py, which api/finish.py runs as a Python function beside this site.
import { callPython } from "./python";
import { SafeError } from "./safe-error";

/** Both are PNGs: the sprite at its own size, larger for several people and as large as they are for five or more, and a copy of 1024 pixels square with hard edges. */
export type Finished = {
  sprite: Buffer;
  scaled: Buffer;
  figure: [columns: number, rows: number];
  /** Set when the figure is outside the usual limits, such as someone crouching. The sprite is whole, so the caller decides. */
  problem: "height" | "proportions" | null;
};

/** Another cleanup held the function too long. Nothing is wrong with this picture, so sending it again can work. */
export class FinishBusy extends SafeError {}

const MOST_SECONDS = 60; // the function's maxDuration in vercel.json

/** people is how many the picture shows, or for five or more what draw() counted. Throws when this picture can't become a sprite, and FinishBusy when a later try can work. */
export async function finish(raw: Buffer, people = 1): Promise<Finished> {
  const { status, reply } = await callPython("finish", raw, MOST_SECONDS, people === 1 ? {} : { "X-People": String(people) });
  if (status === 503) throw new FinishBusy("finish: busy, try again");
  const said = reply as { error?: string; sprite: string; scaled: string; figure: Finished["figure"]; problem: Finished["problem"] } | null;
  if (status !== 200 || !said) throw new SafeError(`finish: ${status} ${said?.error ?? "no answer"}`);
  return { sprite: Buffer.from(said.sprite, "base64"), scaled: Buffer.from(said.scaled, "base64"), figure: said.figure, problem: said.problem };
}
