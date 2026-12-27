// What the home page and app/api/sprite agree on.

/** The page's own photos, shrunk to 1152 pixels, stay well under this. */
export const MAX_PHOTO_BYTES = 2_000_000;

/** Why there is no sprite. These come from the generator, so the photo was looked at. */
export type SpriteProblem = "no-person" | "several-people" | "refused" | "failed";
export type SpriteError = SpriteProblem | "locked" | "unavailable" | "too-large" | "not-a-photo" | "free-used" | "too-many" | "too-many-failed";

/** Free sprites per network address until it is forgotten, 85 days after the start. With more than one, "Make another" shows for a guest too and uses the next. */
export const FREE_SPRITES: number = 1;

/** One drawing, by its run id. Both pictures are data URLs of PNGs: 80 pixels square and 1024. */
export type SpriteRun = { run: string } & (
  | { state: "running" }
  | { state: "done"; sprite: string; scaled: string }
  | { state: "failed"; error: SpriteProblem }
);
export type SpriteReply = SpriteRun | { error: SpriteError };
