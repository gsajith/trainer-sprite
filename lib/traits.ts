// Reads what a sprite needs to know about a photo, in one call to Jev, and words it for the image
// model. The photo leads on appearance and the words lead on structure: build, pose and framing are
// stated, while hair and clothes are only flagged, because no list covers how they can be arranged.
import { type FigureSize, figureSize } from "./figure-size";
import { type Box, callJev, type Picture } from "./jev";
import type { Answers, Likely } from "./questions";
import { ALL_QUESTIONS, PERSON, TRAIT_QUESTIONS } from "./trait-questions";

type Questions = typeof ALL_QUESTIONS;
type Boxes = "headBox" | "bodyBox";
type Choices = { [Name in Exclude<keyof Questions, Boxes>]: keyof Questions[Name]["criteria"] };

export type Traits = Record<Boxes, Box> & {
  /** The most likely answer to each multiple choice question. */
  chosen: Choices;
  /** How large to draw the figure. */
  target: FigureSize;
};

const PHOTO = "picture-photo";

const top = (likely: Likely) => Object.keys(likely).reduce((best, value) => (likely[value] > likely[best] ? value : best));

/** What the match found out about the same photo, when it has run. */
type Matched = {
  /** Its answers, so they aren't asked for again. */
  answers?: Answers;
  /** The number of the mannequin it chose, which sets the figure's size. */
  mannequin?: string;
};

export async function readTraits(photo: Picture, match: Matched = {}): Promise<Traits> {
  // The match doesn't say whom to look at, so its answers only count when there is one person.
  const known = match.answers && top(match.answers.people) === "1" ? match.answers : undefined;
  const answers = await callJev(
    { [PHOTO]: photo },
    { photo: PHOTO, person: PERSON },
    known ? TRAIT_QUESTIONS : ALL_QUESTIONS,
  );
  const { headBox, bodyBox, ...choices } = answers as Record<Boxes, { box: Box }> & Record<string, { probabilities: Likely }>;
  const chosen = Object.fromEntries([
    ...Object.entries(known ?? {}).map(([name, likely]) => [name, top(likely)]),
    ...Object.entries(choices).map(([name, { probabilities }]) => [name, top(probabilities)]),
  ]) as Choices;
  return { chosen, headBox: headBox.box, bodyBox: bodyBox.box, target: figureSize(chosen.build, match.mannequin) };
}

// Jev gives the sides of a box to two decimals, so a height can be this far off.
const ROUNDING = 0.01;

/** The height of the person in the photo, in heads, or null when the photo can't show it. The sprite's own is `target`. */
export function headsHigh({ chosen, headBox, bodyBox }: Traits): number | null {
  const measurable =
    chosen.stance === "standing" && chosen.lowest === "feet" && chosen.headTop === "inside" && chosen.camera === "level";
  if (!measurable) return null;
  const head = headBox.bottom - headBox.top;
  // From the top of the head, not of the body's box, which a raised hand can pass.
  const heads = (bodyBox.bottom - headBox.top) / head;
  // Nobody is outside 3 to 10. In a small head, rounding alone can move the result by more than a head.
  return heads >= 3 && heads <= 10 && (heads + 1) * ROUNDING <= head ? heads : null;
}

/** What the picture has to keep. For the cleanup too, so it doesn't merge or erase it. */
export const flags = ({ chosen }: Traits) => ({
  hair: chosen.hairColours === "more",
  top: chosen.topColours === "more",
  bottom: chosen.bottomColours === "more",
  onHead: chosen.onHead === "yes",
  onFace: chosen.onFace === "yes",
  carried: chosen.carried === "yes",
});

/** The match has no slim build, so its average is split by the other question. */
export const build = ({ chosen }: Traits) => (chosen.build === "average" && chosen.slim === "slim" ? "slim" : chosen.build);

/** Words for each answer. One without words adds no line. */
type Words<Name extends keyof Choices> = Record<Choices[Name], string | null>;

const BUILDS: Record<ReturnType<typeof build>, string> = {
  slim: "The person has a slim build.",
  average: "The person has an average build.",
  broad: "The person has a broad, heavy build.",
  child: "The person is a young child. Draw a child's body.",
};
const STANCES: Words<"stance"> = {
  standing: "The person stands upright.",
  wide: "The legs are wide apart and bent.",
  crouching: "The person crouches.",
  kneeling: "The person kneels.",
  sitting: "The person sits.",
  running: "The person walks or runs.",
  jumping: "The person is in the air or on one leg.",
  "not visible": "The photo doesn't show what the legs do. Draw the person standing.",
};
const ARMS: Words<"leftArm"> = {
  down: "hangs down beside the body",
  raised: "is raised, with the hand above the shoulder",
  out: "is stretched out",
  "on head": "has its hand on the head",
  "on hip": "has its hand on the hip or in a pocket",
  "in front": "is bent in front of the body",
  "not visible": null,
};
const FACINGS: Words<"facing"> = {
  front: "The body faces the viewer.",
  side: "The body is turned to one side.",
  back: "The body faces away from the viewer.",
};
const HEADS: Words<"head"> = {
  straight: "The head is straight and faces the viewer.",
  left: "The head is turned to the left side of the picture.",
  right: "The head is turned to the right side of the picture.",
  away: "The head is turned away from the viewer.",
};
const NO_LEGS = "The photo cuts off the legs. Draw them, and the shoes, to suit the outfit.";
const CUTS: Words<"lowest"> = {
  feet: null,
  shins: "The photo cuts off the feet. Draw them to suit the outfit.",
  thighs: "The photo cuts off the lower legs. Draw them, and the shoes, to suit the outfit.",
  waist: NO_LEGS,
  chest: NO_LEGS,
};
const HAIR: Words<"hairLength"> = {
  none: "bald or shaved",
  short: "short",
  medium: "down to between the chin and the shoulders",
  long: "below the shoulders",
  up: "tied or pinned up",
  "not visible": null,
};
const VOLUMES: Words<"hairVolume"> = { flat: "close to the head", some: "standing out a little", big: "standing out far" };
const TOPS: Words<"topShape"> = { fitted: "fitted", loose: "loose", "long coat": "a long coat or jacket", sleeveless: "sleeveless" };
const LEGS: Words<"bottomShape"> = { trousers: "trousers", shorts: "shorts", skirt: "a skirt", dress: "a dress", "not visible": null };
const SHOES: Words<"footwear"> = { slim: "slim", bulky: "bulky", "not visible": null };

const FLAGGED: Record<keyof ReturnType<typeof flags>, string> = {
  hair: "The hair has more than one colour. Keep the arrangement as in the photo.",
  top: "The top has more than one colour. Keep the arrangement as in the photo.",
  bottom: "The clothes on the legs have more than one colour. Keep the arrangement as in the photo.",
  onHead: "There is something on the head. Keep it as in the photo.",
  onFace: "There is something on the face. Keep it as in the photo.",
  carried: "The person holds something or wears something across the body. Keep it as in the photo.",
};

/** The lines for the image model, appearance last. They go at the end of the prompt. */
export function promptLines(traits: Traits): string[] {
  const { chosen } = traits;
  const heads = headsHigh(traits);
  const flagged = flags(traits);
  const arm = (side: string, does: string | null) =>
    does
      ? `The arm on the ${side} side of the picture ${does}.`
      : `The photo doesn't show the arm on the ${side} side of the picture. Draw it to suit the pose.`;
  const roughly = (part: string, shape: string | null) => shape && `${part}, roughly: ${shape}.`;
  const hair = HAIR[chosen.hairLength];
  return [
    BUILDS[build(traits)],
    heads && `The person in the photo is about ${Math.round(heads)} heads tall, from the top of the hair or hat to the soles.`,
    STANCES[chosen.stance],
    arm("left", ARMS[chosen.leftArm]),
    arm("right", ARMS[chosen.rightArm]),
    FACINGS[chosen.facing],
    HEADS[chosen.head],
    chosen.headTop === "cut off" && "The photo cuts off the top of the head. Draw the rest of it to match.",
    CUTS[chosen.lowest],

    roughly("Hair", hair && chosen.hairLength !== "none" ? `${hair}, ${VOLUMES[chosen.hairVolume]}` : hair),
    roughly("Top", TOPS[chosen.topShape]),
    roughly("Legs", LEGS[chosen.bottomShape]),
    roughly("Shoes", SHOES[chosen.footwear]),

    ...(Object.keys(FLAGGED) as (keyof typeof FLAGGED)[]).map((part) => flagged[part] && FLAGGED[part]),
  ].filter((line) => typeof line === "string");
}
