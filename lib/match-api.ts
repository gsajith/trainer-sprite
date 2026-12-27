// What the Match page and its route agree on.

/** Vercel refuses request bodies over 4.5 MB. The page shrinks photos to well under this. */
export const MAX_UPLOAD_BYTES = 4_000_000;

/** "alike" is what the page writes after a match's percentage. */
export const VERSIONS = {
  a: { name: "A: pick from all", alike: "alike" },
  b: { name: "B: shortlist, then pick", alike: "alike" },
  c: { name: "C: pose only, pick from all", alike: "alike in pose" },
  d: { name: "D: pose only, shortlist, then pick", alike: "alike in pose" },
};
export type Version = keyof typeof VERSIONS;
export const isVersion = (text: string | null): text is Version => text !== null && Object.hasOwn(VERSIONS, text);

/** Pick and alike are percentages: how sure Jev is of this sprite, and how much the traits share. */
export type MatchResult = { id: string; pick: number; alike: number; reasons: string[]; sprite: string };
export type MatchReply = { matches: MatchResult[]; dollars: number; seconds: number };

export type MatchError = "locked" | "unavailable" | "too-large" | "not-a-photo" | "too-many" | "failed";
