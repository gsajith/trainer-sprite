// The versions Gautham is comparing (issue #54). The losing ones go.
import { askJev, type Picture } from "./jev";
import { type Match, rank, shortlist, type Sprite, sprites } from "./match";
import type { Version } from "./match-api";
import { enlargedSprites } from "./match-store";
import { type PhotoTraits, POSE_QUESTIONS, QUESTIONS } from "./questions";
import { SafeError } from "./safe-error";

const PHOTO = "picture-photo";
const spriteName = (id: string) => `picture-sprite-${id}`;

/** The question "which of these", with a picture for each option, and the pictures it needs. */
async function pickFrom(options: Sprite[], instructions: string) {
  const enlarged = await enlargedSprites();
  const pictures: Record<string, Picture> = {};
  for (const { id } of options) {
    const base64 = enlarged.get(id);
    if (!base64) throw new SafeError(`sprite ${id} is missing from the database`);
    pictures[spriteName(id)] = { format: "png", base64 };
  }
  const question = {
    type: "choice",
    instructions,
    criteria: Object.fromEntries(options.map(({ id }) => [id, spriteName(id)])),
  };
  return { pictures, question };
}

type Result = { matches: Match[]; dollars: number };
type Matcher = (photo: Picture) => Promise<Result>;

/** What a version goes by: the trait questions, and how it asks for the pick. */
type Basis = { questions: typeof QUESTIONS | typeof POSE_QUESTIONS; pick: string };
const LOOK: Basis = {
  questions: QUESTIONS,
  pick: "Each option is a pixel art sprite of a person. Which sprite most closely resembles the person in the photo?",
};
/** For choosing the pose of a mannequin, which has no clothes. */
const POSE: Basis = {
  questions: POSE_QUESTIONS,
  pick: "Each option is a pixel art sprite of a person. Which sprite has the pose and body build closest to the person in the photo? Compare only the arms, the legs, the way the body faces and the build. Ignore clothes, hair and accessories.",
};

/** One call. Jev picks from every sprite and answers the trait questions at once. */
const pickFromAll =
  ({ questions, pick }: Basis): Matcher =>
  async (photo) => {
    const all = sprites();
    const { pictures, question } = await pickFrom(all, pick);
    const { answers, dollars } = await askJev({ [PHOTO]: photo, ...pictures }, { photo: PHOTO }, { ...questions, pick: question });
    return { matches: rank(answers as PhotoTraits, answers.pick, all), dollars };
  };

/** Two calls. The traits choose a shortlist, then Jev picks from that. */
const shortlistFirst =
  ({ questions, pick }: Basis): Matcher =>
  async (photo) => {
    const first = await askJev({ [PHOTO]: photo }, { photo: PHOTO }, questions);
    const traits = first.answers as PhotoTraits;
    const best = shortlist(traits, sprites());
    const { pictures, question } = await pickFrom(best, pick);
    const second = await askJev({ [PHOTO]: photo, ...pictures }, { photo: PHOTO }, { pick: question });
    return { matches: rank(traits, second.answers.pick, best), dollars: first.dollars + second.dollars };
  };

export const MATCHERS: Record<Version, Matcher> = {
  a: pickFromAll(LOOK),
  b: shortlistFirst(LOOK),
  c: pickFromAll(POSE),
  d: shortlistFirst(POSE),
};
