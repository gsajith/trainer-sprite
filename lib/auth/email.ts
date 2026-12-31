import { createHmac } from "node:crypto";
import { Resend } from "resend";
import { button, emailHtml, link, paragraph, small, SUPPORT } from "@/lib/email-layout";
import { tell } from "@/lib/health";
import { take } from "@/lib/match-store";
import { SafeError } from "@/lib/safe-error";

const PER_ADDRESS = { name: "sign-in-email", most: 5, hours: 24 };
// One visitor asking for many addresses would use up the 100 emails a day of Resend's free plan, which
// forwarded support mail needs 20 of.
const PER_VISITOR = { name: "sign-in-email-from", most: 20, hours: 24 };
const IN_TOTAL = { name: "sign-in-email", most: 80, hours: 24 };

/** The limits table gets a keyed hash, never the address itself. */
const keyed = (text: string) => createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update(`sign-in-email:${text}`).digest("hex");

/** In production a link must never reach the log, so there sign-in needs the key. With a key it needs the sender too. */
export const canEmail = () => (process.env.RESEND_API_KEY ? !!process.env.EMAIL_FROM : process.env.NODE_ENV !== "production");

/**
 * Emails the link through Resend, or without a key prints it to the server's log. Over a limit it sends nothing.
 * It runs after the response has gone, so neither the answer nor its timing tells whether an email was sent.
 */
export async function sendSignInEmail(to: string, url: string, visitor: string): Promise<void> {
  try {
    const key = process.env.RESEND_API_KEY;
    // The total is there for Resend's quota, which a link that is only printed doesn't use.
    const printed = !key && process.env.NODE_ENV !== "production";
    const own = (await take(PER_VISITOR, keyed(visitor))) && (await take(PER_ADDRESS, keyed(to.toLowerCase())));
    if (!own || !(printed || (await take(IN_TOTAL)))) {
      tell({ event: "sign-in email not sent", reason: own ? "site limit" : "own limit" });
      return console.warn("sign-in email not sent: over a daily limit");
    }
    if (!key) return console.log(`sign-in link: ${url}`);
    const { error } = await new Resend(key).emails.send(
      { from: process.env.EMAIL_FROM!, to, replyTo: SUPPORT, subject: TITLE, text: text(url), html: html(url) },
      { signal: AbortSignal.timeout(15_000) },
    );
    // Resend's message can quote the address, so only its name for the error goes to the log.
    if (error) throw new SafeError(`Resend answered ${error.statusCode ?? "nothing"} ${error.name}`);
  } catch (error) {
    tell({ event: "sign-in email not sent", reason: error instanceof SafeError ? "email service" : "database" });
    console.error(`sign-in email failed: ${error instanceof SafeError ? error.message : "no answer from the database or Resend"}`);
  }
}

const TITLE = "Sign in to SpriteBooth";
const EXPIRES = "The link expires in 15 minutes.";
const IGNORE = "If you didn't ask to sign in, ignore this email. Nobody can sign in without the link.";

const text = (url: string) => `${TITLE}:\n\n${url}\n\n${EXPIRES}\n\n${IGNORE}\n\nQuestions? Write to ${SUPPORT}.`;

const html = (url: string) =>
  emailHtml(TITLE, [paragraph(EXPIRES), button(url, "Sign in"), small(`Or paste this address into your browser:<br>${link(url)}`), small(IGNORE)].join("\n"));
