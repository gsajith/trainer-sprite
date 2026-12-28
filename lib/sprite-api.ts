// What the home page and app/api/sprite agree on.

/** The page's own photos, shrunk to 1152 pixels, stay well under this. */
export const MAX_PHOTO_BYTES = 2_000_000;

/** Why the check turns a photo away. An unsafe one is "refused", which tells the visitor no more than that. */
export type Refusal = "refused" | "under-18" | "not-real" | "no-person";
/** What the sprite of a photo will likely get wrong. */
export type Warning = "several-people" | "upper-body" | "legs" | "lower-legs" | "feet" | "back" | "face" | "head" | "pose" | "covered" | "small" | "dark" | "blurry" | "colors";

/** Why there is no sprite. These come from the generator, so the photo was looked at. */
export type SpriteProblem = "no-person" | "refused" | "failed";
export type SpriteError = SpriteProblem | Refusal | "photo-limit" | "site-limit" | "unchecked" | "locked" | "unavailable" | "too-large" | "not-a-photo" | "free-used" | "too-many" | "too-many-failed";

/** Free sprites per network address until it is forgotten, 85 days after the start. A browser gets one, whatever this is. */
export const FREE_SPRITES: number = 1;

/** One drawing, by its run id. Both pictures are data URLs of PNGs: 80 pixels square and 1024. */
export type SpriteRun = { run: string } & (
  | { state: "running" }
  | { state: "done"; sprite: string; scaled: string }
  | { state: "failed"; error: SpriteProblem }
);
/**
 * Warnings mean that nothing was started: the visitor goes on with `x-anyway`, or chooses another photo. `wait` is how many
 * seconds a limit lasts. `checked` is the signed answer of the photo's check, which comes back in `x-checked` with the
 * same photo, so it isn't checked twice.
 */
export type SpriteReply = (SpriteRun | { error: SpriteError; wait?: number } | { warnings: Warning[] }) & { checked?: string };
