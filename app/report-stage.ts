import type { Start } from "@/lib/attempts";

/** The stages that the server can't see by itself, for app/api/credits/stage. */
export type Report = { attempt: string } & (
  | { stage: "start"; detail: Exclude<Start, "account">; photo: boolean }
  | { stage: "pack"; pack: number }
  | { stage: "back"; detail: "cancelled" }
);

/** Tells the server about a stage of buying. Nothing waits for it, and when it is blocked or lost the purchase goes on. */
export function reportStage(report: Report): void {
  // Not a server action: Next.js sends those one after the other, so a slow one would hold up the checkout.
  fetch("/api/credits/stage", { method: "POST", keepalive: true, body: JSON.stringify(report) }).catch(() => {});
}

/** Starts an attempt and gives its number. */
export function startAttempt(detail: Exclude<Start, "account">, photo: boolean): string {
  const attempt = crypto.randomUUID();
  reportStage({ attempt, stage: "start", detail, photo });
  return attempt;
}
