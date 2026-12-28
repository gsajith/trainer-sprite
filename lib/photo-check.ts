// Decides whether a photo can become a sprite, before anything is drawn from it.
import { CHECK_QUESTIONS, GROUP_CHECK_QUESTIONS, PERSON_AMONG_ALL } from "./check-questions";
import { groupsOn } from "./groups";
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

type Questions = typeof CHECK_QUESTIONS;
/** How many people a photo is about, passers-by left out. "more" is five or more. */
export type People = Exclude<keyof Questions["people"]["criteria"], "0">;

/** Refused, or fine apart from the flaws, the worst first. With several people, and group sprites off, `person` says where the one to draw is. */
export type Verdict = { refused: Refusal } | { people: People; flaws: Flaw[]; person?: Box };

type Choices = { [Name in Exclude<keyof Questions, "bodyBox">]: keyof Questions[Name]["criteria"] };

/** A person who fills less of the photo's height or width than this loses detail in the drawing. */
const SMALL = 0.45;
/** How sure Jev has to be of these, because it takes good photos for them: one in stark black and white for a drawing, a low camera for a steep one. Also how sure it has to be that nobody is a child, or that everybody is dressed. */
const SURE = 0.7;

/** The photo is a JPEG that checkedPhoto made. Throws when either service gives no answer. An unsafe photo goes to the first one only. */
export async function checkPhoto(photo: Buffer): Promise<Verdict> {
  if (await isUnsafe(photo)) return { refused: "unsafe" };
  const name = "picture-photo";
  const [person, questions] = groupsOn() ? [PERSON_AMONG_ALL, GROUP_CHECK_QUESTIONS] : [PERSON, CHECK_QUESTIONS];
  const answers = await callJev({ [name]: { format: "jpeg", base64: photo.toString("base64") } }, { photo: name, person }, questions);
  return judge(answers);
}

type Asked = Awaited<ReturnType<typeof callJev>>;

function judge(answers: Asked): Verdict {
  const names = Object.keys(CHECK_QUESTIONS) as (keyof Questions)[];
  const { box } = (answers.bodyBox ?? {}) as { box?: Box };
  const chosen = Object.fromEntries(names.filter((name) => name !== "bodyBox").map((name) => [name, likeliest(name, answers)])) as Choices;
  if (!box) throw new SafeError("Jev left out bodyBox");
  chosen.people = counted(answers);

  if (chosen.hate === "yes") return { refused: "unsafe" };
  if (groupsOn()) {
    demandSense(answers);
    const [adults, dressed] = ["minor", "bare"].map((name) => {
      const { no = 0, yes = 0 } = Object.fromEntries(chances(name, answers));
      return no >= SURE && yes <= 1 - SURE;
    });
    if (!adults && !dressed) return { refused: "unsafe" };
  } else if (chosen.minor === "yes") return { refused: "under-18" };
  if (sureNot("kind", ["photo"], answers)) return { refused: "not-real" };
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
    angle: sureNot("angle", ["usual"], answers),
    small: Math.max(box.bottom - box.top, box.right - box.left) < SMALL,
    dark: chosen.light === "dark",
    blurry: chosen.sharpness === "blurry",
    colors: sureNot("light", ["normal", "dark"], answers),
  };
  return { people: chosen.people, flaws: (Object.keys(FLAWS) as Flaw[]).filter((flaw) => found[flaw]), ...(several && !groupsOn() && { person: box }) };
}

function likeliest(name: string, answers: Asked): string {
  return chances(name, answers).sort(([, a], [, b]) => b - a)[0][0];
}

/** Three and up count as one answer first. Split over three answers, a doubtful photo of a group would lose to one person or nobody. */
function counted(answers: Asked): Choices["people"] {
  const sorted = chances("people", answers).sort(([, a], [, b]) => b - a) as [Choices["people"], number][];
  const group = sorted.filter(([count]) => ["3", "4", "more"].includes(count));
  const fewer = sorted.find((one) => !group.includes(one));
  const sum = group.reduce((total, [, chance]) => total + chance, 0);
  return (!fewer || sum > fewer[1] ? group[0] : fewer)[0];
}

/** Whether it is surely something else than these. */
function sureNot<Name extends keyof Choices>(name: Name, these: Choices[Name][], answers: Asked): boolean {
  return chances(name, answers).reduce((sum, [value, chance]) => sum + ((these as string[]).includes(value) ? 0 : chance), 0) >= SURE;
}

/** Throws unless every answer is made of chances for what we offered, and they come close to 1 together. An odd one could pass for a good photo. */
function demandSense(answers: Asked) {
  for (const [name, question] of Object.entries(GROUP_CHECK_QUESTIONS)) {
    if (!("criteria" in question)) continue;
    const given = chances(name, answers);
    const fits = given.every(([value, chance]) => Object.hasOwn(question.criteria, value) && typeof chance === "number" && chance >= 0 && chance <= 1);
    const sum = given.reduce((total, [, chance]) => total + chance, 0);
    if (!fits || sum < 0.9 || sum > 1.1) throw new SafeError(`Jev gave an odd answer about ${name}`);
  }
}

function chances(name: string, answers: Asked): [string, number][] {
  const found = Object.entries(((answers[name] ?? {}) as { probabilities?: Likely }).probabilities ?? {});
  if (!found.length) throw new SafeError(`Jev left out ${name}`);
  return found;
}
