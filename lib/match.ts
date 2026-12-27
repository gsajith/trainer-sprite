// Puts the reference sprites in order for one photo: number of people first, then build, then pose.
import marks from "@/scripts/spike/style/marks.json";
import type { Answers, Build, Likely, Pose } from "./questions";
import spritePoses from "./sprite-poses.json";

export type Sprite = {
  id: string;
  /** Jev's answers about the sprite. */
  pose: Pose;
  /** Marked by eye: "1" or "2". */
  people: string;
  /** Marked by eye too: a padded coat or a crouch misled Jev. */
  build: Build;
  /** The same for every pose of one character. */
  character: string;
};

export type Match = { id: string; pick: number; alike: number; reasons: string[] };

// The numbers were fixed before the check photos were run, and not tuned on them (issue #54). The order
// of builds came later, after a photo of a toddler matched adults.
/** How much each part of a pose counts. Each arm counts on its own. */
const WEIGHTS = { arm: 6, stance: 10, facing: 2 };
/** Sprites of the photo's own build come first, then the others in this order. */
const CLOSEST_BUILDS: Record<Build, Build[]> = {
  child: ["child", "average", "broad"],
  average: ["average", "broad", "child"],
  broad: ["broad", "average", "child"],
};
// Under this, Jev's pick is a guess among many, so the pose decides the order.
const NEAR_ZERO = 0.02;
const SHORTLIST = 15;

export function sprites(): Sprite[] {
  const { tags, same_character } = marks.trainer;
  const tagged = (values: Record<string, string[]>, id: string) =>
    Object.keys(values).find((value) => values[value].includes(id));
  return Object.entries(spritePoses as unknown as Record<string, Pose>).map(([id, pose]) => ({
    id,
    pose,
    people: tagged(tags.people, id) ?? marks.default_tags.people,
    build: (tagged(tags.build, id) ?? marks.default_tags.build) as Build,
    character: same_character.find((ids) => ids.includes(id))?.[0] ?? id,
  }));
}

/** The likeliest answer. */
export const top = (likely: Likely) =>
  Object.keys(likely).reduce((best, value) => (likely[value] > likely[best] ? value : best));

/** How much two lists of probabilities share, from 0 to 1. */
const overlap = (a: Likely, b: Likely) =>
  Object.keys(a).reduce((sum, value) => sum + Math.min(a[value], b[value] ?? 0), 0);

/** Which of the sprite's arms goes with the photo's left one. A mirrored pose is the same pose. */
function armPairs(photo: Pose, sprite: Pose): [Likely, Likely][] {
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

/** How alike the poses are, out of 100. What the photo doesn't show counts for less, for every sprite alike. */
export function alike(photo: Pose, sprite: Pose): number {
  let score = 0;
  let most = 0;
  const add = (weight: number, a: Likely, b: Likely) => {
    const seen = weight * (1 - (a["not visible"] ?? 0));
    score += seen * overlap(a, b);
    most += seen;
  };
  for (const [a, b] of armPairs(photo, sprite)) add(WEIGHTS.arm, a, b);
  add(WEIGHTS.stance, photo.stance, sprite.stance);
  add(WEIGHTS.facing, photo.facing, sprite.facing);
  return (100 * score) / most;
}

const isAlone = (photo: Answers) => !["2", "more"].includes(top(photo.people));

/** 0 when the builds are the same, 1 for the next closest, then 2. */
const buildsApart = (photo: Answers, { build }: Sprite) => CLOSEST_BUILDS[top(photo.build) as Build].indexOf(build);

/** One person never gets a sprite of two. */
const allowed = (photo: Answers, all: Sprite[]) => (isAlone(photo) ? all.filter(({ people }) => people === "1") : all);

/** What no score can overturn: two or more people get the sprites of two first, and then build decides. */
const byRule = (photo: Answers, a: Sprite, b: Sprite) =>
  Number(!isAlone(photo)) * (Number(b.people !== "1") - Number(a.people !== "1")) ||
  buildsApart(photo, a) - buildsApart(photo, b);

function onePerCharacter<T extends { sprite: Sprite }>(ranked: T[]): T[] {
  const seen = new Set<string>();
  return ranked.filter(({ sprite: { character } }) => !seen.has(character) && seen.add(character));
}

/** The sprites Jev gets to pick from. */
export function shortlist(photo: Answers, all: Sprite[]): Sprite[] {
  return rank(photo, {}, all)
    .slice(0, SHORTLIST)
    .map(({ id }) => all.find((sprite) => sprite.id === id)!);
}

/** Best first. Within the rules Jev's picks set the order, and pose decides among sprites it hardly considered. */
export function rank(photo: Answers, picks: Likely, all: Sprite[]): Match[] {
  const scored = allowed(photo, all).map((sprite) => {
    const pick = picks[sprite.id] ?? 0;
    return { sprite, pick, order: pick < NEAR_ZERO ? 0 : pick, score: alike(photo, sprite.pose) };
  });
  scored.sort((a, b) => byRule(photo, a.sprite, b.sprite) || b.order - a.order || b.score - a.score);
  return onePerCharacter(scored).map(({ sprite, pick, score }) => ({
    id: sprite.id,
    pick,
    alike: score,
    reasons: reasons(photo, sprite),
  }));
}

const BUILDS: Record<Build, string> = { child: "Child", average: "Average build", broad: "Broad build" };
const ARMS: Record<string, string> = {
  down: "Arm down",
  raised: "Arm raised",
  out: "Arm out",
  "on head": "Hand on head",
  "on hip": "Hand on hip",
  "in front": "Arm in front",
};
const STANCES: Record<string, string> = {
  standing: "Standing",
  wide: "Legs apart",
  crouching: "Crouching",
  kneeling: "Kneeling",
  sitting: "Sitting",
  running: "Running",
  jumping: "Jumping",
};
const FACINGS: Record<string, string> = { front: "Facing forward", side: "Side on", back: "Facing away" };

/** What both have, and the sprite's build even when it differs. */
function reasons(photo: Answers, sprite: Sprite): string[] {
  const shared = (words: Record<string, string>, a: Likely, b: Likely) => (top(a) === top(b) ? words[top(a)] : undefined);
  const found = [
    !isAlone(photo) && sprite.people !== "1" ? "Two people" : undefined,
    BUILDS[sprite.build] + (buildsApart(photo, sprite) ? ", the next closest" : ""),
    ...armPairs(photo, sprite.pose).map(([a, b]) => shared(ARMS, a, b)),
    shared(STANCES, photo.stance, sprite.pose.stance),
    shared(FACINGS, photo.facing, sprite.pose.facing),
  ];
  return [...new Set(found.filter((text) => text !== undefined))];
}
