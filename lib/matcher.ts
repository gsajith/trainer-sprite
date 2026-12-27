// Finds the reference sprites closest to a person in build and pose, in two calls to Jev.
import { askJev, type Picture } from "./jev";
import { type Match, rank, shortlist, sprites } from "./match";
import { enlargedSprites } from "./match-store";
import { type Answers, QUESTIONS } from "./questions";
import { SafeError } from "./safe-error";

const PHOTO = "picture-photo";
const spriteName = (id: string) => `picture-sprite-${id}`;
// Clothes are left out because the match will also choose a mannequin, which has none.
const PICK =
  "Each option is a pixel art sprite of a person. Which sprite has the pose and body build closest to the person in the photo? Compare only the arms, the legs, the way the body faces and the build. Ignore clothes, hair and accessories.";

/** How many people there are, and the build and pose. */
export const lookAt = async (photo: Picture) => (await askJev({ [PHOTO]: photo }, { photo: PHOTO }, QUESTIONS)) as Answers;

/** Best first. The answers about the photo choose a shortlist, then Jev picks from that. */
export async function findMatches(photo: Picture, known?: Answers): Promise<Match[]> {
  const enlarged = await enlargedSprites();
  if (!enlarged.size) throw new SafeError("the database has no kept sprites");

  const answers = known ?? (await lookAt(photo));
  const best = shortlist(answers, sprites().filter(({ id }) => enlarged.has(id)));
  const pictures: Record<string, Picture> = { [PHOTO]: photo };
  for (const { id } of best) pictures[spriteName(id)] = { format: "png", base64: enlarged.get(id)! };
  const criteria = Object.fromEntries(best.map(({ id }) => [id, spriteName(id)]));
  const { pick } = await askJev(pictures, { photo: PHOTO }, { pick: { type: "choice", instructions: PICK, criteria } });
  return rank(answers, pick, best);
}
