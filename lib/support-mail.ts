// Passes a message Resend received on to the owner. Resend's webhook says only that a message came, so
// its content is read back from Resend first.
import PostalMime from "postal-mime";
import { type CreateEmailOptions, Resend } from "resend";
import { emailHtml, escaped, paragraph } from "./email-layout";
import { SafeError } from "./safe-error";

const MOST_MS = 45_000; // for all calls together, so a failure is noted before the route's own limit
const MOST_BYTES = 40_000_000; // Resend sends 40 MB at most, and attachments take as much room in both
export const UNREADABLE = "over the Resend quota when it came, so it can't be read";
const CONTENT_REFUSED = [400, 413, 422]; // sending the same message again would get the same answer

/** The error's name only: Resend's messages can hold the forward-to address. */
const failure = (step: string, { name, statusCode }: { name: string; statusCode: number | null }) => new SafeError(`${step}: ${statusCode ?? "no answer"} ${name}`);

/** Throws when a later try can work. The owner gets a short notice of a message that can't be sent on. */
export async function forwardToOwner(id: string, sender: string): Promise<"forwarded" | "notice sent" | typeof UNREADABLE> {
  // Only a full-access key can read received mail. It sends too, so this needs no second one.
  const resend = new Resend(process.env.RESEND_RECEIVING_API_KEY);
  const addresses = { from: process.env.EMAIL_FROM!, to: process.env.SUPPORT_FORWARD_TO! };
  const signal = AbortSignal.timeout(MOST_MS);
  // With the key, Resend itself won't send a message twice within a day, even when its first answer got lost.
  const send = async (email: CreateEmailOptions, idempotencyKey: string) => (await resend.emails.send(email, { idempotencyKey, signal })).error;

  const received = await resend.emails.receiving.get(id, { html_format: "cid" }, { signal });
  // Resend never gives this one out, and it turns off a webhook that keeps failing.
  if (received.error?.name === "email_above_quota") return UNREADABLE;
  if (received.error) throw failure("reading", received.error);
  if (!received.data.raw) throw new SafeError("reading: no raw message");

  const message = await readMessage(received.data.raw.download_url, signal);
  if (message) {
    const refused = await send({ ...addresses, replyTo: sender, ...message }, `support-mail/${id}`);
    if (!refused) return "forwarded";
    if (!CONTENT_REFUSED.includes(refused.statusCode ?? 0)) throw failure("sending", refused);
  }

  const text = `A message from ${sender} couldn't be forwarded, for example because of its size or a file type Resend doesn't send. Read it in the Resend dashboard, under Emails, Receiving. Its id is ${id}.`;
  const subject = "Support mail: a message that couldn't be forwarded";
  const error = await send({ ...addresses, subject, text, html: emailHtml(subject, paragraph(escaped(text))) }, `support-mail/${id}/notice`);
  if (error) throw failure("sending the notice", error);
  return "notice sent";
}

/** Null when it is too large to send or can't be parsed. */
async function readMessage(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new SafeError(`downloading: ${response.status}`);
  if (Number(response.headers.get("content-length")) > MOST_BYTES) return null;
  const raw = await response.arrayBuffer();
  const parsed = await PostalMime.parse(raw, { attachmentEncoding: "base64" }).catch(() => null);
  return (
    parsed && {
      // The prefix tells it from the site's own mail, which comes from the same address.
      subject: `Support mail: ${parsed.subject || "(no subject)"}`,
      text: parsed.text || (parsed.html ? "" : "(no text)"),
      html: parsed.html,
      attachments: parsed.attachments.map(({ filename, content, mimeType, contentId }) => ({
        filename: filename || "attachment",
        content: String(content),
        contentType: mimeType,
        contentId: contentId?.replace(/^<|>$/g, ""), // how the HTML names a picture inside it
      })),
    }
  );
}
