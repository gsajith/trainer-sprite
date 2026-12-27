// Puts the reference sprites in order for one photo. Every version shares it.
import marks from "@/scripts/spike/style/marks.json";
import type { Likely, PhotoTraits, Trait, Traits } from "./questions";
import spriteTraits from "./sprite-traits.json";

export type Sprite = {
  id: string;
  /** Jev's answers about the sprite. */
  traits: Traits;
  /** Marked by eye, and trusted over Jev's answers: "1" or "2", and "none", "vehicle" or "large prop". */
  people: string;
  extras: string;
  /** Marked by eye too: a padded coat or a crouch misled Jev. Only a match on pose uses it. */
  build: Build;
  /** The same for every pose of one character. */
  character: string;
};

type Build = "child" | "average" | "broad";

export type Match = { id: string; pick: number; alike: number; reasons: string[] };

// All fixed before the check photos were run, and not tuned on them (issue #54).
// How much each trait counts when two sets of traits are compared. They add up to 100. "arms" is both.
// A question the photo wasn't asked counts for nothing. A match on pose has 24 left, because there
// build is a rule and not a weight.
const WEIGHTS = {
  hair: 14,
  hat: 14,
  arms: 12,
  topColour: 10,
  stance: 10,
  bottomColour: 8,
  glasses: 8,
  beard: 8,
  hatColour: 6,
  build: 6,
  facing: 2,
  gloves: 2,
};
// What a vehicle or large prop costs a sprite when the photo has none: points of trait score, and a
// share of its chance of being picked.
const EXTRAS_POINTS = 20;
const EXTRAS_SHARE = 0.5;
// A match on pose puts sprites of the photo's own build first, then the others in this order.
const CLOSEST_BUILDS: Record<Build, Build[]> = {
  child: ["child", "average", "broad"],
  average: ["average", "broad", "child"],
  broad: ["broad", "average", "child"],
};
// Under this, Jev's pick is a guess among many, so the traits decide the order.
const NEAR_ZERO = 0.02;
export const SHORTLIST = 15;

export function sprites(): Sprite[] {
  const { tags, same_character } = marks.trainer;
  const tagged = (values: Record<string, string[]>, id: string) =>
    Object.keys(values).find((value) => values[value].includes(id));
  return Object.entries(spriteTraits as unknown as Record<string, Traits>).map(([id, traits]) => ({
    id,
    traits,
    people: tagged(tags.people, id) ?? marks.default_tags.people,
    extras: tagged(tags.extras, id) ?? marks.default_tags.extras,
    build: (tagged(tags.build, id) ?? marks.default_tags.build) as Build,
    character: same_character.find((ids) => ids.includes(id))?.[0] ?? id,
  }));
}

const top = (likely: Likely) =>
  Object.keys(likely).reduce((best, value) => (likely[value] > likely[best] ? value : best));

/** How much two lists of probabilities share, from 0 to 1. */
const overlap = (a: Likely, b: Likely) =>
  Object.keys(a).reduce((sum, value) => sum + Math.min(a[value], b[value] ?? 0), 0);

/** Which of the sprite's arms goes with the photo's left one. A mirrored pose is the same pose. */
function armPairs(photo: PhotoTraits, sprite: Traits): [Likely, Likely][] {
  const same: [Likely, Likely][] = [
    [photo.leftArm, sprite.leftArm],
    [photo.rightArm, sprite.rightArm],
  ];
  const mirrored: [Likely, Likely][] = [
    [photo.leftArm, sprite.rightArm],
    [photo.rightArm, sprite.leftArm],
  ];
  const total = (pairs: [Likely, Likely][]) => pairs.reduce((sum, [a, b]) => sum + overlap(a, b), 0);
  return total(mirrored) > total(same) ? mirrored : same;
}

/** How alike the traits are, out of 100. What the photo doesn't show counts for less, for every sprite alike. */
export function alike(photo: PhotoTraits, sprite: Sprite): number {
  let score = 0;
  let most = 0;
  const add = (weight: number, a: Likely, b: Likely) => {
    const seen = weight * (1 - (a["not visible"] ?? 0));
    score += seen * overlap(a, b);
    most += seen;
  };
  for (const [trait, weight] of Object.entries(WEIGHTS)) {
    const seen = trait === "build" && isPoseOnly(photo) ? undefined : photo[trait as Trait];
    if (trait === "arms") for (const [a, b] of armPairs(photo, sprite.traits)) add(weight / 2, a, b);
    else if (seen) add(weight, seen, sprite.traits[trait as Trait]);
  }
  return Math.max(0, (100 * score) / most - EXTRAS_POINTS * unwantedExtras(photo, sprite));
}

/** From 0 to 1: how sure it is that the sprite has a vehicle or large prop the photo doesn't. */
const unwantedExtras = (photo: PhotoTraits, { extras }: Sprite) =>
  extras === "none" || !photo.extras ? 0 : 1 - (photo.extras[extras] ?? 0);

/** Whether Jev was asked about pose and build only. */
const isPoseOnly = (photo: PhotoTraits) => !photo.hair;

/** 0 when the builds are the same, 1 for the next closest, then 2. */
const buildsApart = (photo: PhotoTraits, { build }: Sprite) => CLOSEST_BUILDS[top(photo.build) as Build].indexOf(build);

const isAlone = (photo: PhotoTraits) => top(photo.people) === "1";

/** One person never gets a sprite of two. Two or more people get the sprites of two first. */
function byPeople(photo: PhotoTraits, all: Sprite[]): Sprite[] {
  const single = all.filter(({ people }) => people === "1");
  return isAlone(photo) ? single : [...all.filter(({ people }) => people !== "1"), ...single];
}

function onePerCharacter<T extends { sprite: Sprite }>(ranked: T[]): T[] {
  const seen = new Set<string>();
  return ranked.filter(({ sprite: { character } }) => !seen.has(character) && seen.add(character));
}

/** The sprites most alike by traits alone, for the second call of versions B and D. */
export function shortlist(photo: PhotoTraits, all: Sprite[]): Sprite[] {
  const scored = byPeople(photo, all).map((sprite) => ({ sprite, score: alike(photo, sprite) }));
  scored.sort((a, b) => byRule(photo, a.sprite, b.sprite) || b.score - a.score);
  return onePerCharacter(scored)
    .slice(0, SHORTLIST)
    .map(({ sprite }) => sprite);
}

/** What no score can overturn: the number of people, then, for a match on pose, the build. */
const byRule = (photo: PhotoTraits, a: Sprite, b: Sprite) =>
  (isAlone(photo) ? 0 : Number(b.people !== "1") - Number(a.people !== "1")) ||
  (isPoseOnly(photo) ? buildsApart(photo, a) - buildsApart(photo, b) : 0);

/** Best first. Jev's picks set the order, and the traits decide among sprites it hardly considered. */
export function rank(photo: PhotoTraits, picks: Likely, all: Sprite[]): Match[] {
  const scored = byPeople(photo, all).map((sprite) => {
    const pick = (picks[sprite.id] ?? 0) * (1 - EXTRAS_SHARE * unwantedExtras(photo, sprite));
    return { sprite, pick, order: pick < NEAR_ZERO ? 0 : pick, score: alike(photo, sprite) };
  });
  scored.sort((a, b) => byRule(photo, a.sprite, b.sprite) || b.order - a.order || b.score - a.score);
  return onePerCharacter(scored).map(({ sprite, pick, score }) => ({
    id: sprite.id,
    pick,
    alike: score,
    reasons: reasons(photo, sprite),
  }));
}

const ARMS: Record<string, string> = {
  down: "Arm down",
  raised: "Arm raised",
  out: "Arm out",
  "on head": "Hand on head",
  "on hip": "Hand on hip",
  "in front": "Arm in front",
};
const BUILDS: Record<Build, string> = { child: "Child", average: "Average build", broad: "Broad build" };
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** What both have, most telling first, then what neither has. */
function reasons(photo: PhotoTraits, sprite: Sprite): string[] {
  const shared = (trait: Trait) => {
    const seen = photo[trait];
    const value = seen && top(seen);
    return value && value === top(sprite.traits[trait]) ? value : null;
  };
  const word = (trait: Trait, words: (value: string) => string | undefined) => {
    const value = shared(trait);
    return value ? words(value) : undefined;
  };
  const colour = (part: string) => (value: string) =>
    ["none", "not visible"].includes(value) ? undefined : `${capital(value)} ${part}`;
  const isPair = !isAlone(photo) && sprite.people !== "1";
  const hasExtras = sprite.extras !== "none" && !!photo.extras && top(photo.extras) === sprite.extras;
  const poseOnly = isPoseOnly(photo);
  const found = [
    isPair ? "Two people" : undefined,
    poseOnly ? BUILDS[sprite.build] + (buildsApart(photo, sprite) ? ", the next closest" : "") : undefined,
    word("hat", (value) => ({ cap: "Cap", brim: "Hat with a brim", soft: "Soft hat", tall: "Tall hat", headband: "Headband", "helmet or hood": "Helmet or hood" })[value]),
    word("hair", (value) => (value === "bald" ? "Bald" : value === "hidden" ? undefined : `${capital(value === "tied" ? "tied-up" : value === "medium" ? "medium-length" : value)} hair`)),
    word("glasses", (value) => (value === "yes" ? "Glasses" : undefined)),
    word("beard", (value) => (value === "yes" ? "Beard" : undefined)),
    ...armPairs(photo, sprite.traits).map(([a, b]) => (top(a) === top(b) ? ARMS[top(a)] : undefined)),
    word("stance", (value) => ({ wide: "Legs apart", crouching: "Crouching", kneeling: "Kneeling", sitting: "Sitting", running: "Running", jumping: "Jumping" })[value]),
    hasExtras ? capital(sprite.extras) : undefined,
    word("topColour", colour("top")),
    word("bottomColour", colour("bottoms")),
    poseOnly ? undefined : word("build", (value) => ({ broad: "Broad build", child: "Child" })[value]),
    word("gloves", (value) => (value === "yes" ? "Gloves" : undefined)),
    word("hat", (value) => (value === "none" ? "No hat" : undefined)),
    word("glasses", (value) => (value === "no" ? "No glasses" : undefined)),
    word("beard", (value) => (value === "no" ? "No beard" : undefined)),
    // Too plain to mention beside hats and hair.
    poseOnly ? word("stance", (value) => (value === "standing" ? "Standing" : undefined)) : undefined,
    poseOnly ? word("facing", (value) => ({ front: "Facing forward", side: "Side on", back: "Facing away" })[value]) : undefined,
  ];
  return [...new Set(found.filter((text) => text !== undefined))].slice(0, 6);
}
