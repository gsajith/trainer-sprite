// What Jev is asked about a photo so a sprite can be drawn from it, beside the match's own QUESTIONS.
// lib/traits.ts turns the answers into prompt lines. Asked in one call, 27 with the match's six.
import { QUESTIONS } from "./questions";

/** The one to look at when there are more. The check of a photo uses the same words (lib/check-questions.ts). */
export const NEAREST = "The person nearest to the camera, who takes up the most of the picture. If two are the same size, the one further left.";

/** Sent with the photo for the questions below, which are all about that person. */
export const PERSON = `${NEAREST} Every question is about this person only.`;

const COLOURS = { one: "One plain colour. Light and shadow don't count as colours", more: "More than one colour, a pattern, stripes, lettering or a logo" };
const THERE = { no: "Nothing", yes: "Something" };

export const TRAIT_QUESTIONS = {
  // Structure
  // The match asks for average, broad or child. This splits its average.
  slim: {
    type: "choice",
    instructions: "How wide are the person's body and limbs for their height?",
    criteria: { slim: "Narrow: a thin body, thin arms and thin legs", average: "Neither thin nor heavy", broad: "Wide or heavy" },
  },
  head: {
    type: "choice",
    instructions: "Which way does the person's face point?",
    criteria: {
      straight: "At the viewer: both eyes, or both lenses of the glasses, are seen from the front",
      left: "Towards the left side of the picture",
      right: "Towards the right side of the picture",
      away: "Away from the viewer: the face can't be seen",
    },
  },
  lowest: {
    type: "choice",
    instructions: "What is the lowest part of the person's body inside the picture?",
    criteria: {
      feet: "The feet: the whole length of the person is in the picture",
      shins: "The shins or knees: the feet are cut off",
      thighs: "The thighs: the picture ends above the knees",
      waist: "The waist or hips: the legs are cut off",
      chest: "The chest or shoulders: only the head and upper body are in the picture",
    },
  },
  headTop: {
    type: "choice",
    instructions: "Is the top of the person's hair or hat inside the picture?",
    criteria: { inside: "Yes, all of it", "cut off": "No, the top edge of the picture cuts it off" },
  },
  headBox: {
    type: "box",
    instructions: "The person's head, from the top of the hair or hat to the bottom of the chin. Leave out the neck, and hair that hangs below the chin.",
  },
  bodyBox: {
    type: "box",
    instructions: "The whole person, from the top of the hair or hat to the soles of the shoes, with both arms and both legs.",
  },

  // Appearance, only whether there is something to keep
  hairColours: {
    type: "choice",
    instructions: "How many colours does the person's hair have?",
    criteria: { one: "One hair colour. Light and shadow don't count", more: "More than one, such as dyed parts or streaks", "not visible": "No hair, or it is covered" },
  },
  topColours: {
    type: "choice",
    instructions: "How many colours do the clothes on the person's upper body have, taken together?",
    criteria: COLOURS,
  },
  bottomColours: {
    type: "choice",
    instructions: "How many colours do the clothes on the person's legs have? Leave out the shoes.",
    criteria: { ...COLOURS, "not visible": "Outside the picture, hidden, or bare legs" },
  },
  onHead: {
    type: "choice",
    instructions: "Is there something on the person's head, such as a hat, a hood, a headband or a large hair clip?",
    criteria: THERE,
  },
  onFace: {
    type: "choice",
    instructions: "Is there something on the person's face: glasses, sunglasses, a mask, a beard or a moustache?",
    criteria: THERE,
  },
  carried: {
    type: "choice",
    instructions: "Does the person hold something, or wear something across the body, such as a bag, a strap or a tied sweater?",
    criteria: THERE,
  },

  // Silhouette
  hairLength: {
    type: "choice",
    instructions: "How long is the person's hair?",
    criteria: {
      none: "Bald or shaved",
      short: "Ends above the chin",
      medium: "Ends between the chin and the shoulders",
      long: "Ends below the shoulders",
      up: "Tied up or pinned up, so it doesn't hang down",
      "not visible": "Covered or outside the picture",
    },
  },
  hairVolume: {
    type: "choice",
    instructions: "How far does the person's hair stand out from the head?",
    criteria: { flat: "It lies close to the head", some: "It stands out a little", big: "It stands out far and makes the head look much larger" },
  },
  topShape: {
    type: "choice",
    instructions: "What shape is the outermost piece of clothing on the person's upper body?",
    criteria: {
      fitted: "Follows the body, and ends at the waist or hips",
      loose: "Hangs wide of the body, and ends at the waist or hips",
      "long coat": "A coat or jacket that reaches the thighs or lower",
      sleeveless: "Leaves the arms bare up to the shoulders",
    },
  },
  bottomShape: {
    type: "choice",
    instructions: "What shape are the clothes on the person's legs?",
    criteria: {
      trousers: "Two long legs",
      shorts: "Two legs that end at the knee or above",
      skirt: "A skirt, with a separate top",
      dress: "The lower part of a dress",
      "not visible": "Outside the picture or hidden",
    },
  },
  footwear: {
    type: "choice",
    instructions: "How large does the footwear make the person's feet?",
    criteria: {
      slim: "Little larger than the foot: flat or thin shoes, sandals, heels or bare feet",
      bulky: "Much larger than the foot: thick soles, large trainers or heavy boots",
      "not visible": "Outside the picture or hidden",
    },
  },

  // For code only, never for the image model
  subject: {
    type: "choice",
    instructions: "Where in the picture is the person?",
    criteria: { left: "In the left third", middle: "In the middle", right: "In the right third" },
  },
  light: {
    type: "choice",
    instructions: "What is the light in the picture like?",
    criteria: {
      normal: "Skin and clothes show their own colours",
      dark: "So dark that parts of the person can't be made out",
      tinted: "Coloured light or a filter changes the colours of skin and clothes",
      "black and white": "The picture has no colours",
    },
  },
  skin: {
    type: "choice",
    instructions: "How light or dark is the person's skin in the picture?",
    criteria: { "1": "Very light", "2": "Light", "3": "Medium", "4": "Dark", "5": "Very dark" },
  },
  camera: {
    type: "choice",
    instructions: "From what height is the person seen?",
    criteria: {
      level: "From about the height of the person's chest or face",
      below: "From below, looking up: the legs look long and the head small",
      above: "From above, looking down: the head looks large and the legs short",
    },
  },
} as const;

/** Everything about a photo in one call: the match's questions and these. */
export const ALL_QUESTIONS = { ...QUESTIONS, ...TRAIT_QUESTIONS } as const;
