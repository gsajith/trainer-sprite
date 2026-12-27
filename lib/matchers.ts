// The two versions Gautham is comparing (issue #54). The losing one goes.
import { askJev, type Picture } from "./jev";
import { type Match, rank, shortlist, type Sprite, sprites } from "./match";
import type { Version } from "./match-api";
import { enlargedSprites } from "./match-store";
import { type Likely, QUESTIONS, type Traits } from "./questions";
import { SafeError } from "./safe-error";

const PHOTO = "picture-photo";
const spriteName = (id: string) => `picture-sprite-${id}`;

/** The question "which of these", with a picture for each option, and the pictures it needs. */
async function pickFrom(options: Sprite[]) {
  const enlarged = await enlargedSprites();
  const pictures: Record<string, Picture> = {};
  for (const { id } of options) {
    const base64 = enlarged.get(id);
    if (!base64) throw new SafeError(`sprite ${id} is missing from the database`);
    pictures[spriteName(id)] = { format: "png", base64 };
  }
  const question = {
    type: "choice",
    instructions:
      "Each option is a pixel art sprite of a person. Which sprite most closely resembles the person in the photo?",
    criteria: Object.fromEntries(options.map(({ id }) => [id, spriteName(id)])),
  };
  return { pictures, question };
}

type Result = { matches: Match[]; dollars: number };

/** A: one call. Jev picks from every sprite and answers the trait questions at once. */
async function pickFromAll(photo: Picture): Promise<Result> {
  const all = sprites();
  const { pictures, question } = await pickFrom(all);
  const { answers, dollars } = await askJev({ [PHOTO]: photo, ...pictures }, { photo: PHOTO }, { ...QUESTIONS, pick: question });
  return { matches: rank(answers as Traits, answers.pick, all), dollars };
}

/** B: two calls. The traits choose a shortlist, then Jev picks from that. */
async function shortlistFirst(photo: Picture): Promise<Result> {
  const first = await askJev({ [PHOTO]: photo }, { photo: PHOTO }, QUESTIONS);
  const traits = first.answers as Traits;
  const best = shortlist(traits, sprites());
  const { pictures, question } = await pickFrom(best);
  const second = await askJev({ [PHOTO]: photo, ...pictures }, { photo: PHOTO }, { pick: question });
  const picks: Likely = second.answers.pick;
  return { matches: rank(traits, picks, best), dollars: first.dollars + second.dollars };
}

export const MATCHERS: Record<Version, (photo: Picture) => Promise<Result>> = { a: pickFromAll, b: shortlistFirst };
