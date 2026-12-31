// Tells PostHog how the site is doing: each drawing's end, each turn-away by a limit, checkouts that don't open and sign-in emails that
// don't go out. docs/analytics.md lists the events. Everything in one is a number or a word from the lists here, so none can say who
// it was about, and nothing that a browser sends gets into it.
import { after } from "next/server";
import { posthogKey, sendEvents } from "./posthog-stages";
import type { FailedStep } from "./sprite-generator";

/** `paid` is missing where nobody knows it: before a free sprite or a credit was taken. */
export type Health =
  | { event: "drawing made"; paid?: boolean; seconds: number; cost: number }
  | { event: "drawing refused"; by: "check" | "not a photo" | "too large" }
  | { event: "drawing refused"; by: "drawing"; paid?: boolean; seconds: number; cost: number }
  /** No drawing was started, or its server stopped before it ended. */
  | { event: "drawing failed"; at: "settings" | "database" | "check" | "never ended"; paid?: boolean }
  | { event: "drawing failed"; at: FailedStep; paid?: boolean; seconds: number; cost: number }
  | { event: "turned away"; limit: "photo limit" | "daily cap" | "failed drawings" | "free sprite used" }
  | { event: "checkout not opened"; reason: "settings" | "no buyer" | "limit" | "database" | "payment page" }
  /** "own limit" is one visitor's or one address's, and "site limit" stops everybody. */
  | { event: "sign-in email not sent"; reason: "own limit" | "site limit" | "email service" | "database" };

/** Of one event in one way, per server. Anybody can have themselves turned away without end, and the plan takes 1 million events a month. */
export const MOST_A_MINUTE = 60;
const sent = new Map<string, number>();
let minute = 0;

function overLimit(name: string): boolean {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) sent.clear();
  minute = now;
  sent.set(name, (sent.get(name) ?? 0) + 1);
  return sent.get(name)! > MOST_A_MINUTE;
}

/** Sends it once the reply is out. It never throws, and nothing waits for it. */
export function tell(health: Health): void {
  if (!posthogKey()) return;
  // A drawing that ran always counts: it has a cost, so its own limits bound how many there are.
  if (!("cost" in health) && overLimit(Object.values(health).join())) return;
  const { event, ...properties } = health;
  // One name for all of them, because PostHog wants one. It is nobody's.
  const send = () => sendEvents([{ event, properties: { distinct_id: "server", ...properties } }]).catch(() => console.error("event not sent to PostHog"));
  try {
    after(send);
  } catch {
    console.error("event not sent to PostHog: no request to send it after");
  }
}
