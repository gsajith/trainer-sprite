// The stages of buying a pack that only the browser sees (app/report-stage.ts). It can't say here that anything was paid.
import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess, visitorKey } from "@/lib/access";
import { beginOf, isAttempt, note, startOf, type Step } from "@/lib/attempts";
import { member } from "@/lib/auth/auth";
import { fromElsewhere } from "@/lib/generator";
import { take } from "@/lib/match-store";
import { packOf } from "@/lib/pack";
import { readUpTo } from "@/lib/upload";

const MOST_BYTES = 500;
/** Per address. A purchase takes two or three. */
const REPORTS = { name: "stage", most: 200, hours: 1 };

const reply = (status: number) => new Response(null, { status });

export async function POST(request: Request) {
  if (fromElsewhere(request.headers)) return reply(403);
  // A member can buy without the access code too, on their account's page.
  const who = await member(request.headers);
  if (!who && !hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) return reply(401);
  const body = await readUpTo(request, MOST_BYTES);
  if (!body) return reply(413);
  const report = parsed(body.toString());
  const begin = report?.stage === "start" && beginOf(report);
  const cancelled = report?.stage === "back" && report.detail === "cancelled" && isAttempt(report.attempt);
  if (!begin && !cancelled) return reply(400);
  try {
    if (!(await take(REPORTS, visitorKey(request.headers)))) return reply(429);
  } catch {
    console.error("stage of a purchase not counted: no answer from the database");
    return reply(503);
  }
  if (begin) {
    const pack = packOf(report.pack);
    const press: Step[] = pack ? [{ stage: "pack", pack: pack.credits, guest: !who }] : [];
    note(begin.attempt, [startOf(begin), ...press], undefined, begin.recording);
  } else note(report?.attempt, [{ stage: "back", detail: "cancelled" }], "checkout");
  return reply(204);
}

function parsed(body: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
