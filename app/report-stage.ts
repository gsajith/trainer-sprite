import type { Begin, Start } from "@/lib/attempts";
import { recordingId } from "@/lib/recording";
import { visitSource } from "@/lib/visit";

/** The stages that the server can't see by itself, for app/api/credits/stage: how an attempt started, with the pack once one is pressed, and that the buyer is back without having paid. */
export type Report = ({ stage: "start"; pack?: number } & Begin) | { stage: "back"; detail: "cancelled"; attempt: string };

/** Tells the server about a stage of buying. Nothing waits for it, and when it is blocked or lost the purchase goes on. */
export function reportStage(report: Report): void {
  // Not a server action: Next.js sends those one after the other, so a slow one would hold up the checkout.
  fetch("/api/credits/stage", { method: "POST", keepalive: true, body: JSON.stringify(report) }).catch(() => {});
}

/** An attempt that starts now. */
export const newAttempt = (detail: Start, photo?: boolean): Begin => ({ attempt: crypto.randomUUID(), detail, photo, recording: recordingId(), source: visitSource() });

/** Reports the attempt that this browser left for Stripe's page with, kept in session storage under `key`, as cancelled, once. A payment counts more than this, so it does no harm when the buyer paid after all. */
export function reportBack(key: string): void {
  const attempt = sessionStorage.getItem(key);
  sessionStorage.removeItem(key);
  if (attempt) reportStage({ stage: "back", detail: "cancelled", attempt });
}
