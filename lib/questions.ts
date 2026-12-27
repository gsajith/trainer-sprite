// The questions Jev answers about a photo. The pose ones also went to each reference sprite, once
// (scripts/tag-sprites.ts), so the two sets of answers can be compared. A changed pose question
// means tagging the sprites again.

const ARM = {
  down: "Hanging down beside the body",
  raised: "The hand is higher than the shoulder, and not touching the head",
  out: "Stretched out to the side or to the front",
  "on head": "The hand touches the head, the hair or a hat",
  "on hip": "The hand is on the hip or in a pocket",
  "in front": "Bent in front of the body: folded, or holding something close",
  "not visible": "Hidden or outside the picture",
};

export const POSE_QUESTIONS = {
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
} as const;

export const QUESTIONS = {
  people: {
    type: "choice",
    instructions: "How many people are in the picture?",
    criteria: { "0": "No person", "1": "One person", "2": "Two people", more: "Three people or more" },
  },
  build: {
    type: "choice",
    instructions: "What is the person's build?",
    criteria: {
      average: "An adult or teenager with a slim or average body",
      broad: "An adult with a large, wide or heavy body",
      child: "A young child",
    },
  },
  ...POSE_QUESTIONS,
} as const;

/** How likely each value is, from 0 to 1. */
export type Likely = Record<string, number>;
export type Pose = Record<keyof typeof POSE_QUESTIONS, Likely>;
export type Answers = Record<keyof typeof QUESTIONS, Likely>;
export type Build = keyof typeof QUESTIONS.build.criteria;
