// The stages of buying a pack that only the browser sees (app/report-stage.ts). It can't say here that anything was paid.
import { cookies } from "next/headers";
import { ACCESS_COOKIE, hasAccess, visitorKey } from "@/lib/access";
import { isAttempt, note, type Stage, type Step } from "@/lib/attempts";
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
  if (!hasAccess((await cookies()).get(ACCESS_COOKIE)?.value)) return reply(401);
  const body = await readUpTo(request, MOST_BYTES);
  if (!body) return reply(413);
  const report = parsed(body.toString());
  const step = report && isAttempt(report.attempt) && (await stepOf(report, request.headers));
  if (!step) return reply(400);
  try {
    if (!(await take(REPORTS, visitorKey(request.headers)))) return reply(429);
  } catch {
    console.error("stage of a purchase not counted: no answer from the database");
    return reply(503);
  }
  const onlyAfter: Stage | undefined = step.stage === "back" ? "checkout" : undefined;
  note(report.attempt, [step], onlyAfter);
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

/** Only what the page can say, made anew, so nothing else from the browser gets through. */
async function stepOf({ stage, detail, photo, pack }: Record<string, unknown>, headers: Headers): Promise<Step | null> {
  if (stage === "start" && (detail === "make key" || detail === "coin slot" || detail === "again")) return { stage, detail, photo: photo === true };
  if (stage === "back" && detail === "cancelled") return { stage, detail };
  const known = stage === "pack" && packOf(pack);
  return known ? { stage: "pack", pack: known.credits, guest: !(await member(headers)) } : null;
}
