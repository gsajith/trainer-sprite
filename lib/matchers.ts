// The two versions Gautham is choosing between (issue #54). The losing one goes.
import { askJev, type Picture } from "./jev";
import { type Match, rank, shortlist, type Sprite, sprites } from "./match";
import type { Version } from "./match-api";
import { enlargedSprites } from "./match-store";
import { type Answers, QUESTIONS } from "./questions";
import { SafeError } from "./safe-error";

const PHOTO = "picture-photo";
const spriteName = (id: string) => `picture-sprite-${id}`;
// Clothes are left out because the match will also choose a mannequin, which has none.
const PICK =
  "Each option is a pixel art sprite of a person. Which sprite has the pose and body build closest to the person in the photo? Compare only the arms, the legs, the way the body faces and the build. Ignore clothes, hair and accessories.";

/** The question "which of these", with a picture for each option, and the pictures it needs. */
async function pickFrom(options: Sprite[]) {
  const enlarged = await enlargedSprites();
  const pictures: Record<string, Picture> = {};
  for (const { id } of options) {
    const base64 = enlarged.get(id);
    if (!base64) throw new SafeError(`sprite ${id} is missing from the database`);
    pictures[spriteName(id)] = { format: "png", base64 };
  }
  const criteria = Object.fromEntries(options.map(({ id }) => [id, spriteName(id)]));
  return { pictures, question: { type: "choice", instructions: PICK, criteria } };
}

/** Matches come best first. */
type Matcher = (photo: Picture) => Promise<{ matches: Match[]; dollars: number }>;

/** One call. Jev picks from every sprite and answers the questions about the photo at once. */
const pickFromAll: Matcher = async (photo) => {
  const all = sprites();
  const { pictures, question } = await pickFrom(all);
  const { answers, dollars } = await askJev({ [PHOTO]: photo, ...pictures }, { photo: PHOTO }, { ...QUESTIONS, pick: question });
  return { matches: rank(answers as Answers, answers.pick, all), dollars };
};

/** Two calls. The answers about the photo choose a shortlist, then Jev picks from that. */
const shortlistFirst: Matcher = async (photo) => {
  const first = await askJev({ [PHOTO]: photo }, { photo: PHOTO }, QUESTIONS);
  const about = first.answers as Answers;
  const best = shortlist(about, sprites());
  const { pictures, question } = await pickFrom(best);
  const second = await askJev({ [PHOTO]: photo, ...pictures }, { photo: PHOTO }, { pick: question });
  return { matches: rank(about, second.answers.pick, best), dollars: first.dollars + second.dollars };
};

export const MATCHERS: Record<Version, Matcher> = { c: pickFromAll, d: shortlistFirst };
