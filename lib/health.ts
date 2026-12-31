// Tells PostHog how the site is doing: each drawing's end, each turn-away by a limit, checkouts that don't open and sign-in emails that
// don't go out. docs/analytics.md lists the events. Everything in one is a number or a word from the lists here, so none by
// itself says who it was about, and nothing that a browser sends gets into it.
import { after } from "next/server";
import { take } from "./match-store";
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

/** For the whole site, of one event in one way. Each has a count of its own, so a flood of one hides no other. docs/traffic-and-cost.md says what that makes in a month. */
export const TOLD = { name: "health", most: 250, hours: 24 };
/** The same on one server, only while the database doesn't answer. That has to be told too. */
export const MOST_AN_HOUR = 100;
const sent = new Map<string, number>();
let hour = 0;

function overLimit(name: string): boolean {
  const now = Math.floor(Date.now() / 3_600_000);
  if (now !== hour) sent.clear();
  hour = now;
  sent.set(name, (sent.get(name) ?? 0) + 1);
  return sent.get(name)! > MOST_AN_HOUR;
}

/** Whether there is room for one more. */
const fits = (name: string) => take(TOLD, name).catch(() => !overLimit(name));

/** Counts and sends it once the reply is out. It never throws, and nothing waits for it. */
export function tell(health: Health): void {
  if (!posthogKey()) return;
  const { event, ...properties } = health;
  // One name for all of them, because PostHog wants one. It is nobody's.
  const send = async () => {
    // A drawing that ran is always sent: it has a cost, so its own limits bound how many there are.
    if (!("cost" in health) && !(await fits(Object.values(health).join()))) return;
    await sendEvents([{ event, properties: { distinct_id: "server", ...properties } }]).catch(() => console.error("event not sent to PostHog"));
  };
  try {
    after(send);
  } catch {
    console.error("event not sent to PostHog: no request to send it after");
  }
}
