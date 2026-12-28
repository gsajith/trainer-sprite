// Decides whether a photo can become a sprite, before anything is drawn from it.
import { CHECK_QUESTIONS } from "./check-questions";
import { type Box, callJev } from "./jev";
import { isUnsafe } from "./moderation";
import type { Likely } from "./questions";
import { SafeError } from "./safe-error";
import type { Refusal, Warning } from "./sprite-api";
import { PERSON } from "./trait-questions";

/** Refused, or fine apart from the warnings, the worst first. With several people `person` says where the one to draw is. */
export type Verdict = { refused: Refusal } | { warnings: Warning[]; person?: Box };

type Questions = typeof CHECK_QUESTIONS;
type Choices = { [Name in Exclude<keyof Questions, "bodyBox">]: keyof Questions[Name]["criteria"] };

/** A person who fills less of the photo's height or width than this loses detail in the drawing. */
const SMALL = 0.45;

/** The photo is a JPEG that checkedPhoto made. Throws when either service gives no answer. An unsafe photo goes to the first one only. */
export async function checkPhoto(photo: Buffer): Promise<Verdict> {
  if (await isUnsafe(photo)) return { refused: "refused" };
  const name = "picture-photo";
  const answers = await callJev({ [name]: { format: "jpeg", base64: photo.toString("base64") } }, { photo: name, person: PERSON }, CHECK_QUESTIONS);
  return judge(answers);
}

function judge(answers: Awaited<ReturnType<typeof callJev>>): Verdict {
  const names = Object.keys(CHECK_QUESTIONS) as (keyof Questions)[];
  const { box } = (answers.bodyBox ?? {}) as { box?: Box };
  const chosen = Object.fromEntries(names.filter((name) => name !== "bodyBox").map((name) => [name, likeliest(name, answers)])) as Choices;
  if (!box) throw new SafeError("Jev left out bodyBox");

  if (chosen.hate === "yes") return { refused: "refused" };
  if (chosen.minor === "yes") return { refused: "under-18" };
  if (chosen.kind !== "photo") return { refused: "not-real" };
  if (chosen.people === "0") return { refused: "no-person" };

  const several = chosen.people !== "1";
  const cutOff = ({ feet: undefined, shins: "feet", thighs: "lower-legs", waist: "legs", chest: "upper-body" } as const)[chosen.lowest];
  const back = chosen.facing === "back";
  const small = Math.max(box.bottom - box.top, box.right - box.left) < SMALL;
  const warnings: (Warning | false | undefined)[] = [
    several && "several-people",
    cutOff,
    back && "back",
    !back && chosen.face !== "clear" && "face",
    chosen.headTop === "cut off" && "head",
    ["sitting", "crouching", "kneeling"].includes(chosen.stance) && "pose",
    chosen.covered === "yes" && "covered",
    small && "small",
    chosen.light === "dark" && "dark",
    chosen.sharpness === "blurry" && "blurry",
    ["tinted", "black and white"].includes(chosen.light) && "colors",
  ];
  return { warnings: warnings.filter((warning) => !!warning), ...(several && { person: box }) };
}

function likeliest(name: string, answers: Record<string, { probabilities: Likely } | object>): string {
  const { probabilities = {} } = (answers[name] ?? {}) as { probabilities?: Likely };
  const [best] = Object.entries(probabilities).sort(([, a], [, b]) => b - a);
  if (!best) throw new SafeError(`Jev left out ${name}`);
  return best[0];
}
