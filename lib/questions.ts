// The questions Jev answers about a picture. The same ones go to a photo and, once, to each
// reference sprite (scripts/tag-sprites.ts), so the two sets of answers can be compared. A changed
// question means tagging the sprites again.

const COLOURS = {
  black: null,
  white: null,
  grey: null,
  red: null,
  orange: null,
  yellow: null,
  green: null,
  blue: null,
  purple: null,
  pink: null,
  brown: null,
  beige: null,
};
const ARM = {
  down: "Hanging down beside the body",
  raised: "The hand is higher than the shoulder, and not touching the head",
  out: "Stretched out to the side or to the front",
  "on head": "The hand touches the head, the hair or a hat",
  "on hip": "The hand is on the hip or in a pocket",
  "in front": "Bent in front of the body: folded, or holding something close",
  "not visible": "Hidden or outside the picture",
};

export const QUESTIONS = {
  people: {
    type: "choice",
    instructions: "How many people are in the picture?",
    criteria: { "1": "One person", "2": "Two people", more: "Three people or more" },
  },
  hair: {
    type: "choice",
    instructions: "What is the person's hair like?",
    criteria: {
      short: "Hair above the ears or close to the head",
      medium: "Loose hair between the ears and the shoulders",
      long: "Loose hair past the shoulders",
      tied: "Hair tied up or back: a ponytail, a bun, bunches or braids",
      bald: "No hair on the head",
      hidden: "A hat, helmet or hood covers all the hair",
    },
  },
  hat: {
    type: "choice",
    instructions: "What is the person wearing on their head?",
    criteria: {
      none: "Nothing on the head",
      cap: "A cap with a peak at the front",
      brim: "A hat with a brim all the way round",
      soft: "A soft hat with no peak or brim: a beanie, a beret, a bandana over the hair or a cloth bonnet",
      tall: "A tall hat with no brim, such as a chef's hat",
      headband: "A band or scarf around the head that leaves the hair showing",
      "helmet or hood": "A helmet, a hard hat, or a hood that is up",
    },
  },
  hatColour: {
    type: "choice",
    instructions: "What is the main colour of what the person wears on their head?",
    criteria: { none: "Nothing on the head", ...COLOURS },
  },
  glasses: { type: "noul", instructions: "Is the person wearing glasses, sunglasses or goggles over their eyes?" },
  beard: { type: "noul", instructions: "Does the person have a beard or a moustache?" },
  build: {
    type: "choice",
    instructions: "What is the person's build?",
    criteria: {
      average: "An adult or teenager with a slim or average body",
      broad: "An adult with a large, wide or heavy body",
      child: "A young child",
    },
  },
  topColour: {
    type: "choice",
    instructions: "What is the main colour of the clothes on the person's upper body?",
    criteria: { ...COLOURS, "not visible": "No clothes there, or outside the picture" },
  },
  bottomColour: {
    type: "choice",
    instructions: "What is the main colour of the person's trousers, skirt or shorts?",
    criteria: { ...COLOURS, "not visible": "None to see, or outside the picture" },
  },
  stance: {
    type: "choice",
    instructions: "What are the person's legs doing?",
    criteria: {
      standing: "Standing upright",
      wide: "Lunging, or standing with the legs wide apart and bent",
      crouching: "Crouching or squatting",
      kneeling: "On one knee or both",
      sitting: "Sitting, lying or riding",
      running: "Running or walking",
      jumping: "In the air, or on one leg",
      "not visible": "The legs are hidden or outside the picture",
    },
  },
  leftArm: {
    type: "choice",
    instructions: "What is the arm on the left side of the picture doing?",
    criteria: ARM,
  },
  rightArm: {
    type: "choice",
    instructions: "What is the arm on the right side of the picture doing?",
    criteria: ARM,
  },
  facing: {
    type: "choice",
    instructions: "Which way does the person's body face?",
    criteria: { front: "Towards the viewer", side: "To one side", back: "Away from the viewer" },
  },
  gloves: { type: "noul", instructions: "Is the person wearing gloves?" },
  extras: {
    type: "choice",
    instructions: "What is the largest thing with the person?",
    criteria: {
      none: "Nothing, or only something small",
      bag: "A bag, a case or a backpack of ordinary size",
      creature: "An animal",
      vehicle: "A bicycle, a motorbike or another vehicle",
      "large prop": "An object bigger than the person's torso, such as a guitar, an open umbrella or a very large backpack",
    },
  },
} as const;

export type Trait = keyof typeof QUESTIONS;

const { people, build, stance, leftArm, rightArm, facing } = QUESTIONS;
/** The ones a bare mannequin could answer. Hair, clothes and accessories are left out. */
export const POSE_QUESTIONS = { people, build, stance, leftArm, rightArm, facing };

/** How likely each value is, from 0 to 1. */
export type Likely = Record<string, number>;
export type Traits = Record<Trait, Likely>;
/** The answers about a photo. Some versions ask only the pose questions. */
export type PhotoTraits = Pick<Traits, keyof typeof POSE_QUESTIONS> & Partial<Traits>;

type JevAnswer = { type: "noul"; noul: number } | { type: "choice"; probabilities: Likely };

/** Puts Jev's yes or no answers in the same shape as its choices. */
export const toLikely = (answer: JevAnswer): Likely =>
  answer.type === "noul" ? { yes: answer.noul, no: 1 - answer.noul } : answer.probabilities;
