// What the server sends PostHog, which no ad blocker drops: the events of lib/health.ts, and the stages of buying a pack, for a funnel
// chart. Of those only the ones that lib/attempts.ts has just counted, so each goes out once.
import type { Stage, Visit } from "./attempts";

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
 * it began on, and `source` says where that visit came from.
 */
export async function sendStages(attempt: string, stages: Counted[], { recording, source }: Visit = {}): Promise<void> {
  const events = stages.map((counted) => ({
    event: nameOf(counted),
    timestamp: new Date(counted.at).toISOString(),
    properties: {
      ...source,
      distinct_id: attempt,
      ...(counted.stage === "start" && { detail: counted.detail }),
      ...(counted.photo !== null && { photo: counted.photo }),
      ...(counted.pack !== null && { pack: counted.pack }),
      ...(counted.guest !== null && { guest: counted.guest }),
      ...(recording && { $session_id: recording }),
    },
  }));
  await sendEvents(events);
}

/** Without it nothing is sent. */
export const posthogKey = () => process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

type Event = { event: string; timestamp?: string; properties: { distinct_id: string } & Record<string, string | number | boolean> };

/** Throws when PostHog doesn't take them. */
export async function sendEvents(events: Event[]): Promise<void> {
  const key = posthogKey();
  if (!key || !events.length) return;
  const batch = events.map((event) => ({
    ...event,
    properties: {
      ...event.properties,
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
