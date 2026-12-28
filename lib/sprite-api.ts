// What the home page and app/api/sprite agree on.

/** The page's own photos, shrunk to 1152 pixels, stay well under this. */
export const MAX_PHOTO_BYTES = 2_000_000;

/** Why there is no sprite. These come from the generator, so the photo was looked at. */
export type SpriteProblem = "no-person" | "several-people" | "refused" | "failed";
export type SpriteError = SpriteProblem | "locked" | "unavailable" | "too-large" | "not-a-photo" | "free-used" | "too-many" | "too-many-failed";

// The two lifetimes of the free sprite. docs/spend-paths.md quotes both (lib/spend-doc.test.ts).
/** How long the visitor cookie lasts from the last visit to the home page. */
export const VISITOR_COOKIE_DAYS = 60;
/** How long after a start the hashes of the address and the browser are kept. */
export const FREE_HASH_DAYS = 85;

/** Free sprites per network address until it is forgotten, FREE_HASH_DAYS after the start. A browser gets one, whatever this is. */
export const FREE_SPRITES: number = 1;

/** One drawing, by its run id. Both pictures are data URLs of PNGs: 80 pixels square and 1024. */
export type SpriteRun = { run: string } & (
  | { state: "running" }
  | { state: "done"; sprite: string; scaled: string }
  | { state: "failed"; error: SpriteProblem }
);
export type SpriteReply = SpriteRun | { error: SpriteError };
