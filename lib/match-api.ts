// What the Match page and its route agree on.

/** Vercel refuses request bodies over 4.5 MB. The page shrinks photos to well under this. */
export const MAX_UPLOAD_BYTES = 4_000_000;

export const VERSIONS = { a: "A: pick from all", b: "B: shortlist, then pick" };
export type Version = keyof typeof VERSIONS;

/** Pick and alike are percentages: how sure Jev is of this sprite, and how much the traits share. */
export type MatchResult = { id: string; pick: number; alike: number; reasons: string[]; sprite: string };
export type MatchReply = { matches: MatchResult[]; dollars: number; seconds: number };

export type MatchError = "locked" | "unavailable" | "too-large" | "not-a-photo" | "too-many" | "failed";
