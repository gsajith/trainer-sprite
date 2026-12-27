// What the Match page and its route agree on.

/** Vercel refuses request bodies over 4.5 MB. The page shrinks photos to well under this. */
export const MAX_UPLOAD_BYTES = 4_000_000;

export const VERSIONS = {
  c: "C: pick from all",
  d: "D: shortlist, then pick",
};
export type Version = keyof typeof VERSIONS;
export const isVersion = (text: string | null): text is Version => text !== null && Object.hasOwn(VERSIONS, text);

/** Pick and alike are percentages: how sure Jev is of this sprite, and how much the poses share. */
export type MatchResult = { id: string; pick: number; alike: number; reasons: string[]; sprite: string };
export type MatchReply = { matches: MatchResult[]; dollars: number; seconds: number };

export type MatchError = "locked" | "unavailable" | "too-large" | "not-a-photo" | "too-many" | "failed";
