// The id of the recording that PostHog makes of this page, for the stages of buying a pack (app/report-stage.ts). On its own, so that
// a page doesn't load what makes recordings for it.
let read = (): string => "";

/** lib/posthog.ts says here how to read the id, once it has started. */
export const readWith = (way: () => string) => void (read = way);
/** Nothing when no recording is made. */
export const recordingId = (): string | undefined => read() || undefined;
