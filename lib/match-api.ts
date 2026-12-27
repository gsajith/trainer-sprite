// What the Match page and its route agree on.

/** Vercel refuses request bodies over 4.5 MB. The page shrinks photos to well under this. */
export const MAX_UPLOAD_BYTES = 4_000_000;

export type MatchResult = { id: string; score: number; reasons: string[]; sprite: string };

export type MatchError = "locked" | "unavailable" | "too-large" | "not-a-photo" | "too-many" | "failed";
