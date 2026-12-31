import { createHmac } from "node:crypto";
import { Resend } from "resend";
import { tell } from "@/lib/health";
import { take } from "@/lib/match-store";
import { SafeError } from "@/lib/safe-error";

const PER_ADDRESS = { name: "sign-in-email", most: 5, hours: 24 };
// One visitor asking for many addresses would use up the 100 emails a day of Resend's free plan, which
// forwarded support mail needs 20 of.
const PER_VISITOR = { name: "sign-in-email-from", most: 20, hours: 24 };
const IN_TOTAL = { name: "sign-in-email", most: 80, hours: 24 };

const SUPPORT = "support@spritebooth.com";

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
      { from: process.env.EMAIL_FROM!, to, replyTo: SUPPORT, subject: "Sign in to SpriteBooth", text: text(url), html: html(url) },
      { signal: AbortSignal.timeout(15_000) },
    );
    // Resend's message can quote the address, so only its name for the error goes to the log.
    if (error) throw new SafeError(`Resend answered ${error.statusCode ?? "nothing"} ${error.name}`);
  } catch (error) {
    tell({ event: "sign-in email not sent", reason: error instanceof SafeError ? "email service" : "database" });
    console.error(`sign-in email failed: ${error instanceof SafeError ? error.message : "no answer from the database or Resend"}`);
  }
}

const EXPIRES = "The link expires in 15 minutes.";
const IGNORE = "If you didn't ask to sign in, ignore this email. Nobody can sign in without the link.";

const text = (url: string) => `Sign in to SpriteBooth:\n\n${url}\n\n${EXPIRES}\n\n${IGNORE}\n\nQuestions? Write to ${SUPPORT}.`;

// Tables and inline styles, because Gmail and Outlook drop most other layout.
function html(url: string): string {
  const href = url.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in to SpriteBooth</title>
</head>
<body style="margin:0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 24px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px"><tr><td style="font:16px/1.5 system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#111111">
<h1 style="margin:0 0 8px;font-size:24px;line-height:1.25">Sign in to SpriteBooth</h1>
<p style="margin:0 0 24px">${EXPIRES}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#111111;border-radius:8px">
<a href="${href}" style="display:inline-block;padding:12px 24px;font-weight:600;color:#ffffff;text-decoration:none">Sign in</a>
</td></tr></table>
<p style="margin:24px 0 4px;font-size:14px">Or paste this address into your browser:</p>
<p style="margin:0;font-size:14px;word-break:break-all"><a href="${href}" style="color:#0b57d0">${href}</a></p>
<p style="margin:24px 0 0;font-size:14px;color:#555555">${IGNORE}</p>
<p style="margin:8px 0 0;font-size:14px;color:#555555">Questions? Write to <a href="mailto:${SUPPORT}" style="color:#555555">${SUPPORT}</a>.</p>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}
