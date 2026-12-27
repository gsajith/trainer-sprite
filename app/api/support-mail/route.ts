// Resend calls this for every message the domain receives. Mail to the support address goes on to the owner.
import { Resend, type WebhookEventPayload } from "resend";
import { giveBack, take } from "@/lib/match-store";
import { SafeError } from "@/lib/safe-error";
import { forwardToOwner, UNREADABLE } from "@/lib/support-mail";

export const maxDuration = 60;

const SETTINGS = ["RESEND_RECEIVING_API_KEY", "RESEND_WEBHOOK_SECRET", "SUPPORT_EMAIL", "SUPPORT_FORWARD_TO", "EMAIL_FROM"];
const ONCE = { name: "support-mail", most: 1, hours: 24 };
// Received and sent mail share one quota with the sign-in emails, 100 a day on Resend's free plan.
// The 24 hours start at the first message, not at midnight.
const PER_DAY = { name: "support-mail", most: 20, hours: 24 };

const reply = (status: number) => new Response(null, { status });
const bare = (address: string) => (/<([^<>]*)>\s*$/.exec(address)?.[1] ?? address).trim().toLowerCase();

/** Null unless Resend signed it within the last minutes. */
async function signedEvent(request: Request): Promise<WebhookEventPayload | null> {
  const payload = await request.text();
  const header = (name: string) => request.headers.get(`svix-${name}`) ?? "";
  try {
    return new Resend(process.env.RESEND_RECEIVING_API_KEY).webhooks.verify({
      payload,
      headers: { id: header("id"), timestamp: header("timestamp"), signature: header("signature") },
      webhookSecret: process.env.RESEND_WEBHOOK_SECRET!,
    });
  } catch {
    return null;
  }
}

/** Resend delivers again, for about a day, after any answer but 200. Logs name a message by its id only. */
export async function POST(request: Request) {
  if (SETTINGS.some((name) => !process.env[name])) return reply(503);
  const event = await signedEvent(request);
  if (!event) return reply(401);
  if (event.type !== "email.received") return reply(200);

  const { email_id: id, from, to, cc, bcc, received_for } = event.data;
  const support = bare(process.env.SUPPORT_EMAIL!);
  if (![to, cc, bcc, received_for].some((list) => list?.some((address) => bare(address) === support))) return reply(200);

  // Taken before the calls to Resend, and given back when they fail (ADR 0003).
  let counted = false;
  try {
    if (!(await take(ONCE, id))) return reply(200);
    counted = await take(PER_DAY);
    if (!counted) {
      console.error(`support mail ${id}: over the daily cap, so it is only in the Resend dashboard`);
      return reply(200);
    }
    const outcome = await forwardToOwner(id, from);
    console.log(`support mail ${id}: ${outcome}`);
    if (outcome === UNREADABLE) await giveBack(PER_DAY); // nothing was sent
    return reply(200);
  } catch (error) {
    console.error(`support mail ${id} failed: ${error instanceof SafeError ? error.message : "no answer from the database or Resend"}`);
    try {
      await giveBack(ONCE, id);
      if (counted) await giveBack(PER_DAY);
    } catch {
      console.error(`support mail ${id}: the retries will skip it, so it is only in the Resend dashboard`);
    }
    return reply(502);
  }
}
