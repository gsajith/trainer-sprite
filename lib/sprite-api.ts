// What the home page and app/api/sprite agree on.

/** The page's own photos, shrunk to 1152 pixels, stay well under this. */
export const MAX_PHOTO_BYTES = 2_000_000;

/** What a visitor hears about a photo that the drawing may get wrong. The server knows more (lib/photo-check.ts) and keeps it to itself. */
export type Warning = "several-people" | "not-whole" | "unclear";

/** Why there is no sprite. These come from the generator, so the photo was looked at. */
export type SpriteProblem = "refused" | "failed";
export type SpriteError = SpriteProblem | "photo-limit" | "unchecked" | "locked" | "unavailable" | "too-large" | "not-a-photo" | "free-used" | "too-many" | "too-many-failed";

/** Free sprites per network address until it is forgotten, 85 days after the start. A browser gets one, whatever this is. */
export const FREE_SPRITES: number = 1;

/** One drawing, by its run id. Both pictures are data URLs of PNGs: 80 pixels square and 1024. */
export type SpriteRun = { run: string } & (
  | { state: "running" }
  | { state: "done"; sprite: string; scaled: string }
  | { state: "failed"; error: SpriteProblem }
);
/**
 * A warning means that nothing was started: the visitor goes on with `x-anyway`, or chooses another photo. `wait` is how many
 * seconds a limit lasts. `checked` is the sealed answer of the photo's check, which comes back in `x-checked` with the
 * same photo, so it isn't checked twice.
 */
export type SpriteReply = (SpriteRun | { error: SpriteError; wait?: number } | { warning: Warning }) & { checked?: string };
