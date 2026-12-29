// Sends PostHog the stages of buying a pack, for a funnel chart. Only the server sends them, so no ad blocker drops one, and only
// those that lib/attempts.ts has just counted, so each goes out once.
import type { Stage } from "./attempts";

/** Where PostHog takes events and recordings, for projects in its US region. */
export const EVENTS = "https://us.i.posthog.com";

/** An address that belongs to nobody, kept free for documentation. PostHog stores the sender's when an event has none. */
const NO_ADDRESS = "192.0.2.1";

/** A row that was added to checkout_events. `at` is in milliseconds. */
export type Counted = { stage: Stage; detail: string; photo: boolean | null; pack: number | null; guest: boolean | null; at: number };

/** How the stage ended is part of the name, so that a step of a funnel needs no filter. How an attempt started isn't. */
const nameOf = ({ stage, detail }: Counted) => (detail && stage !== "start" ? `${stage} ${detail}` : stage);

/**
 * The attempt's number stands in for the visitor, so a funnel counts attempts. `recording` links a stage to the recording of the page
 * it began on.
 */
export async function sendStages(attempt: string, stages: Counted[], recording?: string): Promise<void> {
  const key = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!key || !stages.length) return;
  const batch = stages.map((counted) => ({
    event: nameOf(counted),
    timestamp: new Date(counted.at).toISOString(),
    properties: {
      distinct_id: attempt,
      ...(counted.stage === "start" && { detail: counted.detail }),
      ...(counted.photo !== null && { photo: counted.photo }),
      ...(counted.pack !== null && { pack: counted.pack }),
      ...(counted.guest !== null && { guest: counted.guest }),
      ...(recording && { $session_id: recording }),
      $process_person_profile: false,
      $ip: NO_ADDRESS,
      $geoip_disable: true, // or PostHog looks up a place for it
    },
  }));
  const { ok } = await fetch(`${EVENTS}/batch/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: key, batch }),
    signal: AbortSignal.timeout(5000),
  });
  if (!ok) throw new Error("refused");
}
