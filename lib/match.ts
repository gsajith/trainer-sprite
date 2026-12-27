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
  "arm out": "Standing with an arm stretched out away from the body",
  "hand raised": "Standing with a hand lifted to the head or higher than the shoulder",
  "holding something": "Standing and holding or carrying an object",
  "one leg raised": "Standing on one leg",
  "crouching, kneeling or sitting": "Crouching, kneeling or sitting",
  "action pose or wide stance": "Moving, or standing with the legs wide apart",
  "on a vehicle": "Riding a vehicle",
};

export const QUESTIONS = {
  hair: { type: "choice", instructions: "What is the person's hair like?", criteria: HAIR },
  hat: { type: "choice", instructions: "What is the person wearing on their head?", criteria: HAT },
  glasses: { type: "noul", instructions: "Is the person wearing glasses, sunglasses or goggles over their eyes?" },
  beard: { type: "noul", instructions: "Does the person have a beard or a moustache?" },
  build: { type: "choice", instructions: "What is the person's build?", criteria: BUILD },
  pose: { type: "choice", instructions: "What is the person's pose?", criteria: POSE },
} as const;

export type Trait = keyof typeof QUESTIONS;
const TRAITS = Object.keys(QUESTIONS) as Trait[];

/** How likely each value of each trait is, from 0 to 1. */
export type Answers = Record<Trait, Record<string, number>>;

export type Trainer = { id: string; tags: Partial<Record<Trait, string>> };

export type Match = { id: string; score: number; reasons: string[] };

// Set before the first run on the six check photos, and not tuned on them (issue #54). Hair and hat
// say most about who somebody is. A pose or a build is easier to misread.
const WEIGHTS: Record<Trait, number> = { hair: 25, hat: 25, glasses: 15, beard: 15, build: 10, pose: 10 };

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
};

/** Every tagged trainer. Colour tags are not in here: they are unreliable. */
export function trainers(): Trainer[] {
  const { standing, left_out, tags } = marks.trainer;
  const groups: [string | null, string[]][] = [[null, standing], ...Object.entries(left_out)];
  return groups.flatMap(([group, ids]) =>
    ids.map((id) => {
      const own: Trainer["tags"] = Object.fromEntries(
        TRAITS.map((trait) => {
          const value = Object.entries(tags[trait]).find(([, tagged]) => (tagged as string[]).includes(id));
          return [trait, value?.[0] ?? marks.default_tags[trait]];
        }),
      );
      // Outside the standing set, the reason for leaving a trainer out stands in for the pose. Some
      // reasons, such as "child", say nothing about the pose, so it stays unknown.
      if (group) own.pose = group in POSE ? group : undefined;
      return { id, tags: own };
    }),
  );
}

/** Best first. The score is out of 100, and a trait a trainer has no tag for doesn't count. */
export function rank(answers: Answers, all: Trainer[]): Match[] {
  return all
    .map(({ id, tags }) => {
      const known = TRAITS.flatMap((trait) => {
        const value = tags[trait];
        return value ? [{ trait, value, weight: WEIGHTS[trait], likely: answers[trait][value] ?? 0 }] : [];
      });
      const most = known.reduce((sum, { weight }) => sum + weight, 0);
      const score = (100 * known.reduce((sum, { weight, likely }) => sum + weight * likely, 0)) / most;
      const shared = known.filter(({ likely }) => likely >= 0.5);
      // What the two have in common comes before what neither has.
      const has = shared.filter(({ value }) => value !== "no" && value !== "none");
      const lacks = shared.filter((trait) => !has.includes(trait));
      return { id, score, reasons: [...has, ...lacks].map(({ trait, value }) => WORDS[trait][value]) };
    })
    .sort((a, b) => b.score - a.score); // stable, so ties keep the table's order
}
