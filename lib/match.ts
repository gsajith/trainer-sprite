// Scores the tagged reference trainers against what Jev sees in a photo.
import marks from "@/scripts/spike/style/marks.json";

// The labels are the tag table's own values. The descriptions tell Jev what each one covers.
const HAIR = {
  short: "Hair above the ears or close to the head",
  medium: "Loose hair between the ears and the shoulders",
  long: "Loose hair past the shoulders",
  tied: "Hair tied up or back: a ponytail, a bun, bunches or braids",
  bald: "No hair on the head",
  hidden: "A hat, helmet or hood covers all the hair",
};
const HAT = {
  none: "Nothing on the head",
  cap: "A cap with a peak at the front",
  brim: "A hat with a brim all the way round",
  soft: "A soft hat with no peak or brim: a beanie, a beret, a bandana over the hair or a cloth bonnet",
  tall: "A tall hat with no brim, such as a chef's hat",
  headband: "A band or scarf around the head that leaves the hair showing",
  "helmet or hood": "A helmet, a hard hat, or a hood that is up",
};
const BUILD = {
  average: "An adult or teenager with a slim or average body",
  broad: "An adult with a large, wide or heavy body",
  child: "A young child",
};
const POSE = {
  "arms at sides": "Standing with both arms down and empty hands",
  "arms folded": "Standing with the arms crossed or both hands together in front of the body",
  "arm out": "One arm or both stretched out to the side or to the front",
  "hand raised": "Standing with a hand lifted to the head or higher than the shoulder",
  "holding something": "Standing and holding or carrying an object",
  "one leg raised": "Standing on one leg",
  "crouching, kneeling or sitting": "Crouching, kneeling or sitting",
  "action pose or wide stance": "Moving, or standing with the legs wide apart",
  "on a vehicle": "Riding a vehicle",
};
const PEOPLE = { "1": "One person", "2": "Two people", more: "Three people or more" };
const EXTRAS = {
  none: "Nothing bigger than the person's torso",
  creature: "An animal",
  vehicle: "A bicycle, a motorbike or another vehicle",
  "large prop": "An object bigger than the person's torso, such as a guitar, an open umbrella or a very large backpack",
};

export const QUESTIONS = {
  hair: { type: "choice", instructions: "What is the person's hair like?", criteria: HAIR },
  hat: { type: "choice", instructions: "What is the person wearing on their head?", criteria: HAT },
  glasses: { type: "noul", instructions: "Is the person wearing glasses, sunglasses or goggles over their eyes?" },
  beard: { type: "noul", instructions: "Does the person have a beard or a moustache?" },
  build: { type: "choice", instructions: "What is the person's build?", criteria: BUILD },
  pose: { type: "choice", instructions: "What is the person's pose?", criteria: POSE },
  people: { type: "choice", instructions: "How many people are in the photo?", criteria: PEOPLE },
  extras: { type: "choice", instructions: "What large thing is with the person?", criteria: EXTRAS },
} as const;

export type Trait = keyof typeof QUESTIONS;
const TRAITS = Object.keys(QUESTIONS) as Trait[];

/** How likely each value of each trait is, from 0 to 1. */
export type Answers = Record<Trait, Record<string, number>>;

export type Trainer = { id: string; tags: Record<Trait, string> };

export type Match = { id: string; score: number; reasons: string[] };

// Set before the run on the check photos, and not tuned on them (issue #54). They add up to 100.
// Hair, hat and pose are what a person looking at two pictures compares first.
const WEIGHTS = { hair: 22, hat: 22, pose: 22, glasses: 13, beard: 13, build: 8 };
// What a sprite loses for a vehicle or a large prop the photo doesn't have. About one wrong hat.
const EXTRAS_PENALTY = 20;

const WORDS: Record<Trait, Record<string, string>> = {
  hair: {
    short: "Short hair",
    medium: "Medium-length hair",
    long: "Long hair",
    tied: "Tied-up hair",
    bald: "Bald",
    hidden: "Hair hidden",
  },
  hat: {
    none: "No hat",
    cap: "Cap",
    brim: "Hat with a brim",
    soft: "Soft hat",
    tall: "Tall hat",
    headband: "Headband",
    "helmet or hood": "Helmet or hood",
  },
  glasses: { yes: "Glasses", no: "No glasses" },
  beard: { yes: "Beard", no: "No beard" },
  build: { average: "Average build", broad: "Broad build", child: "Child" },
  pose: {
    "arms at sides": "Arms at sides",
    "arms folded": "Arms folded",
    "arm out": "Arm out",
    "hand raised": "Hand raised",
    "holding something": "Holding something",
    "one leg raised": "One leg raised",
    "crouching, kneeling or sitting": "Sitting or crouching",
    "action pose or wide stance": "Action pose",
    "on a vehicle": "On a vehicle",
  },
  people: { "1": "One person", "2": "Two people" },
  extras: { none: "Nothing large", vehicle: "Vehicle", "large prop": "Large prop" },
};

/** Every tagged trainer. Colour tags are not in here: they are unreliable. */
export function trainers(): Trainer[] {
  const { standing, left_out, tags } = marks.trainer;
  const tagged = (values: Record<string, string[]>, id: string) =>
    Object.keys(values).find((value) => values[value].includes(id));
  const groups: [string | null, string[]][] = [[null, standing], ...Object.entries(left_out)];
  return groups.flatMap(([group, ids]) =>
    ids.map((id) => {
      const own = Object.fromEntries(
        TRAITS.map((trait) => [trait, tagged(tags[trait], id) ?? marks.default_tags[trait]]),
      ) as Trainer["tags"];
      // Outside the standing set, the reason for leaving a trainer out is its pose, unless the reason
      // isn't a pose, such as "child". Those have a pose tag of their own.
      if (group) own.pose = tagged(tags.pose_outside_standing_set, id) ?? group;
      return { id, tags: own };
    }),
  );
}

const topAnswer = (likely: Record<string, number>) =>
  Object.keys(likely).reduce((best, value) => (likely[value] > likely[best] ? value : best));

/** Best first. The score is out of 100. */
export function rank(answers: Answers, all: Trainer[]): Match[] {
  const alone = topAnswer(answers.people) === "1";
  const ranked = all
    // One person never gets a sprite of two.
    .filter(({ tags }) => !alone || tags.people === "1")
    .map(({ id, tags }) => {
      const likely = (trait: Trait) => answers[trait][tags[trait]] ?? 0;
      const traits = Object.entries(WEIGHTS) as [keyof typeof WEIGHTS, number][];
      const alike = traits.reduce((sum, [trait, weight]) => sum + weight * likely(trait), 0);
      const penalty = tags.extras === "none" ? 0 : EXTRAS_PENALTY * (1 - likely("extras"));

      const shared = TRAITS.filter((trait) => tags[trait] === topAnswer(answers[trait]));
      // What the two have in common comes before what neither has. One person and nothing large is
      // the usual case, so it isn't worth a line.
      const has = shared.filter((trait) => !["no", "none", "1"].includes(tags[trait]));
      const lacks = shared.filter((trait) => ["hat", "glasses", "beard"].includes(trait) && !has.includes(trait));
      const reasons = [...has, ...lacks].map((trait) => WORDS[trait][tags[trait]]);
      return { id, score: Math.max(0, alike - penalty), reasons, several: tags.people !== "1" };
    })
    // Two people or more get the sprites of two first. The sort is stable, so ties keep the table's order.
    .sort((a, b) => Number(b.several) - Number(a.several) || b.score - a.score);
  return ranked.map(({ id, score, reasons }) => ({ id, score, reasons }));
}
