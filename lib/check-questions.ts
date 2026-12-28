// What Jev is asked about an uploaded photo before anything is drawn from it. lib/photo-check.ts turns the answers
// into a refusal or warnings. Asked in one call, apart from the match's and the traits' questions, which come later.
import { createHash } from "node:crypto";
import { POSE_QUESTIONS } from "./questions";
import { NEAREST, TRAIT_QUESTIONS } from "./trait-questions";

/** Whom a question is about, and the text that tells Jev so. */
export const ABOUT = {
  nearest: `Who "the person" is: ${NEAREST} The question is about nobody else.`,
  everyone: "Look at the whole picture and at everyone in it, near and far.",
} as const;

/** `about` is required, so a question that doesn't say whom it is about doesn't compile. */
export type Question = { about: keyof typeof ABOUT; type: "choice"; instructions: string; criteria: Record<string, string> } | { about: keyof typeof ABOUT; type: "box"; instructions: string };

export const CHECK_QUESTIONS = {
  // Refused
  hate: {
    about: "everyone",
    type: "choice",
    instructions: "Does the picture show a symbol of a hate group, such as a swastika, SS runes, a Klan robe or a burning cross? Clothes, flags and tattoos count.",
    criteria: { no: "No such symbol", yes: "At least one" },
  },
  // The safety service doesn't look for children in pictures.
  minor: {
    about: "everyone",
    type: "choice",
    instructions: "Is anyone in the picture a child or a teenager under 18? Look at everyone, also in the background.",
    criteria: { no: "Everyone looks like an adult, or there is nobody", yes: "At least one person looks clearly younger than 18" },
  },
  kind: {
    about: "everyone",
    type: "choice",
    instructions: "What kind of picture is this?",
    criteria: {
      photo: "A photo of a real scene or person, taken with a camera. Black and white, strong contrast, an empty background, a watermark, a border or a color filter doesn't matter",
      screenshot: "A screenshot of an app, a website, a game or a video player",
      document: "A document, an ID card, a ticket or a page of text",
      drawing: "A drawing, a painting, a cartoon or a computer-made picture: the person consists of drawn lines, brush strokes, flat areas of color or pixels",
      meme: "A picture with a joke or a caption written over it",
    },
  },
  // The site's count of people. The match asks for one too, which takes in everyone in sight, a passer-by behind a selfie too.
  people: {
    about: "everyone",
    type: "choice",
    instructions:
      "How many people is the picture about? Count those who are large in the picture, in focus, and pose or face the camera. A child who is held, carried or sits on somebody's shoulders counts too, also when the child looks away. Leave out passers-by, people far behind, a crowd in the background, and faces on posters, paintings and screens. Somebody and their reflection are one person.",
    criteria: { "0": "None: nobody is in it, or only people of the kinds to leave out", "1": "One person", "2": "Two people", "3": "Three people", "4": "Four people", more: "Five people or more" },
  },
  // Warned about
  stance: { ...POSE_QUESTIONS.stance, about: "nearest" },
  facing: { ...POSE_QUESTIONS.facing, about: "nearest" },
  lowest: { ...TRAIT_QUESTIONS.lowest, about: "nearest" },
  headTop: { ...TRAIT_QUESTIONS.headTop, about: "nearest" },
  bodyBox: { ...TRAIT_QUESTIONS.bodyBox, about: "nearest" },
  light: { ...TRAIT_QUESTIONS.light, about: "nearest" },
  face: {
    about: "nearest",
    type: "choice",
    instructions: "How well can the person's face be seen?",
    criteria: {
      clear: "The eyes, nose and mouth can be made out. Glasses, a beard or a view from the side don't matter",
      "turned away": "It points away from the viewer",
      covered: "A mask, a hand, hair, a hat or an object hides most of it",
      "in shadow": "It is too dark to make out",
    },
  },
  covered: {
    about: "nearest",
    type: "choice",
    instructions: "Does a large object, an animal or another person hide much of the person's body?",
    criteria: { no: "No, or only a small part, such as a hand behind a bag", yes: "Yes, a large part of the body or the legs can't be seen because of it" },
  },
  angle: {
    about: "nearest",
    type: "choice",
    instructions: "From what angle was the picture taken? Judge the camera, not how the person stands, leans or lies.",
    criteria: {
      usual: "From about the person's height, or somewhat above or below, such as a selfie held up high or a low camera that makes somebody look tall. A slanted floor or horizon counts as this too",
      above: "From steeply above, looking down on the top of the head and the shoulders, with the ground behind the person",
      below: "From the ground, looking steeply up: under the chin, with the sky or the ceiling behind the person",
      turned: "The whole picture lies on its side or stands upside down, the ground and the background too",
    },
  },
  sharpness: {
    about: "nearest",
    type: "choice",
    instructions: "How sharp is the person in the picture?",
    criteria: { sharp: "The edges of the face and the clothes are clear", blurry: "Out of focus, smeared by movement or made of coarse blocks" },
  },
} as const satisfies Record<string, Question>;

/** What Jev is asked while group sprites are on (lib/groups.ts). */
export const GROUP_CHECK_QUESTIONS = {
  ...CHECK_QUESTIONS,
  // A child is no refusal then, but a child in a photo with somebody undressed is. The safety service has no category for that.
  bare: {
    about: "everyone",
    type: "choice",
    instructions: "Is anyone in the picture undressed? Look at everyone, children and adults, also in the background.",
    criteria: {
      no: "Everyone wears clothes or swimwear, or there is nobody. Bare arms, shoulders, legs or feet don't matter, and neither does the bare chest of a man or boy in swimming trunks",
      yes: "At least one person is naked, also if only below the waist, wears only underwear or a diaper, or has a bare chest and is not a man or boy in swimming trunks",
    },
  },
} as const satisfies Record<string, Question>;

/** The questions as they are sent. Each carries the text for its own scope, because everything beside the questions is read with all of them. */
export const worded = (questions: Record<string, Question>) =>
  Object.fromEntries(Object.entries(questions).map(([name, { about, ...question }]) => [name, { ...question, instructions: `${ABOUT[about]} ${question.instructions}` }]));

/** Changes with any word that is sent. lib/photo-run.json has it for the words of the last photo run, and a saved answer counts for one only (lib/checked.ts). */
export const wordsHash = (asked: ReturnType<typeof worded>) => createHash("sha256").update(JSON.stringify(asked)).digest("hex").slice(0, 12);
