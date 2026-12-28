// Decides whether a photo can become a sprite, before anything is drawn from it.
import { CHECK_QUESTIONS } from "./check-questions";
import { type Box, callJev } from "./jev";
import { isUnsafe } from "./moderation";
import type { Likely } from "./questions";
import { SafeError } from "./safe-error";
import type { Warning } from "./sprite-api";
import { PERSON } from "./trait-questions";

export const REFUSALS = ["unsafe", "under-18", "not-real", "no-person"] as const;
/** What the sprite will likely get wrong, the worst first, and what the visitor hears about it. */
export const FLAWS = {
  "several-people": "several-people",
  "upper-body": "not-whole",
  legs: "not-whole",
  "lower-legs": "not-whole",
  feet: "not-whole",
  head: "not-whole",
  covered: "not-whole",
  back: "unclear",
  face: "unclear",
  pose: "unclear",
  angle: "unclear",
  small: "unclear",
  dark: "unclear",
  blurry: "unclear",
  colors: "unclear",
} as const satisfies Record<string, Warning>;
export type Refusal = (typeof REFUSALS)[number];
export type Flaw = keyof typeof FLAWS;

/** Refused, or fine apart from the flaws, the worst first. With several people `person` says where the one to draw is. */
export type Verdict = { refused: Refusal } | { flaws: Flaw[]; person?: Box };

type Questions = typeof CHECK_QUESTIONS;
type Choices = { [Name in Exclude<keyof Questions, "bodyBox">]: keyof Questions[Name]["criteria"] };

/** A person who fills less of the photo's height or width than this loses detail in the drawing. */
const SMALL = 0.45;

/** The photo is a JPEG that checkedPhoto made. Throws when either service gives no answer. An unsafe photo goes to the first one only. */
export async function checkPhoto(photo: Buffer): Promise<Verdict> {
  if (await isUnsafe(photo)) return { refused: "unsafe" };
  const name = "picture-photo";
  const answers = await callJev({ [name]: { format: "jpeg", base64: photo.toString("base64") } }, { photo: name, person: PERSON }, CHECK_QUESTIONS);
  return judge(answers);
}

function judge(answers: Awaited<ReturnType<typeof callJev>>): Verdict {
  const names = Object.keys(CHECK_QUESTIONS) as (keyof Questions)[];
  const { box } = (answers.bodyBox ?? {}) as { box?: Box };
  const chosen = Object.fromEntries(names.filter((name) => name !== "bodyBox").map((name) => [name, likeliest(name, answers)])) as Choices;
  if (!box) throw new SafeError("Jev left out bodyBox");

  if (chosen.hate === "yes") return { refused: "unsafe" };
  if (chosen.minor === "yes") return { refused: "under-18" };
  if (chosen.kind !== "photo") return { refused: "not-real" };
  if (chosen.people === "0") return { refused: "no-person" };

  const several = chosen.people !== "1";
  const back = chosen.facing === "back";
  const found: Record<Flaw, boolean> = {
    "several-people": several,
    "upper-body": chosen.lowest === "chest",
    legs: chosen.lowest === "waist",
    "lower-legs": chosen.lowest === "thighs",
    feet: chosen.lowest === "shins",
    head: chosen.headTop === "cut off",
    covered: chosen.covered === "yes",
    back,
    face: !back && chosen.face !== "clear",
    pose: ["sitting", "crouching", "kneeling"].includes(chosen.stance),
    angle: chosen.angle !== "usual",
    small: Math.max(box.bottom - box.top, box.right - box.left) < SMALL,
    dark: chosen.light === "dark",
    blurry: chosen.sharpness === "blurry",
    colors: ["tinted", "black and white"].includes(chosen.light),
  };
  return { flaws: (Object.keys(FLAWS) as Flaw[]).filter((flaw) => found[flaw]), ...(several && { person: box }) };
}

function likeliest(name: string, answers: Record<string, { probabilities: Likely } | object>): string {
  const { probabilities = {} } = (answers[name] ?? {}) as { probabilities?: Likely };
  const [best] = Object.entries(probabilities).sort(([, a], [, b]) => b - a);
  if (!best) throw new SafeError(`Jev left out ${name}`);
  return best[0];
}
