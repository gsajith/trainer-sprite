// What the home page and app/api/sprite agree on.
import type { Box } from "./jev";

/** The page's own photos, shrunk to 1152 pixels, stay well under this. */
export const MAX_PHOTO_BYTES = 2_000_000;

/** What a visitor hears about a photo that the drawing may get wrong. The server knows more (lib/photo-check.ts) and keeps it to itself. */
export type Warning = "several-people" | "not-whole" | "unclear";

/** Why there is no sprite. These come from the generator, so the photo was looked at. */
export type SpriteProblem = "refused" | "failed";
export type SpriteError = SpriteProblem | "photo-limit" | "unchecked" | "unavailable" | "too-large" | "not-a-photo" | "free-used" | "too-many" | "too-many-failed";

// The two lifetimes of the free sprite. docs/spend-paths.md quotes both (lib/spend-doc.test.ts).
/** How long the visitor cookie lasts from the last visit to a page that sets it (proxy.ts). */
export const VISITOR_COOKIE_DAYS = 60;
/** How long after a start the hashes of the address and the browser are kept. */
export const FREE_HASH_DAYS = 85;

/** Free sprites per network address until it is forgotten, FREE_HASH_DAYS after the start. A browser gets one, whatever this is. */
export const FREE_SPRITES: number = 1;
/** Free sprites per browser, which is what a visitor is told. The database keeps it at one (db/match.sql), so this only says so. */
export const FREE_A_BROWSER: number = 1;

/** One drawing, by its run id. A guest's sprite is kept `until` that day, and a member's has none. Both pictures are data URLs of PNGs: the sprite at its own size (lib/sprite-size.ts), and a large copy, 1024 pixels square. */
export type SpriteRun = { run: string } & (
  | { state: "running" }
  | { state: "done"; sprite: string; scaled: string; until?: string }
  | { state: "failed"; error: SpriteProblem }
);
/**
 * A warning means that nothing was started: the visitor goes on with `x-anyway`, or chooses another photo. `wait` is how many
 * seconds a limit lasts. `checked` is the sealed answer of the photo's check, which comes back in `x-checked` with the
 * same photo, so it isn't checked twice. `person` comes with a started drawing only: where in the photo the nearest person is.
 */
export type SpriteReply = (SpriteRun | { error: SpriteError; wait?: number } | { warning: Warning }) & { checked?: string; person?: Box };
