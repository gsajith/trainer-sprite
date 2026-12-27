// What the Match page and its route agree on.

import type { TestFlow } from "./generate-api";

/** Vercel refuses request bodies over 4.5 MB. The page shrinks photos to well under this. */
export const MAX_UPLOAD_BYTES = 4_000_000;

/** Pick and alike are percentages: how sure Jev is of this sprite, and how much the poses share. */
export type MatchResult = { id: string; pick: number; alike: number; reasons: string[]; sprite: string; mannequin?: string };
/** The mannequins and testFlow come only from a dev server with the test flow on. */
export type MatchReply = { matches: MatchResult[]; testFlow?: TestFlow };

export type MatchError = "locked" | "unavailable" | "too-large" | "not-a-photo" | "too-many" | "failed";
