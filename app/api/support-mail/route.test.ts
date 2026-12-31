import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setQuery } from "@/lib/match-store";
import { POST } from "./route";

const SECRET = Buffer.from("a webhook secret for tests").toString("base64");
const OWNER = "owner@private.example";
const RAW_URL = "https://files.example/raw";
const RAW = [
  "From: Jane <jane@customer.example>",
  "To: help@site.example",
  "Subject: My sprite",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="b"',
  "",
  "--b",
  "Content-Type: text/plain",
  "",
  "It has no hat.",
  "--b",
  "Content-Type: text/html",
  "",
  "<p>It has no hat.</p>",
  "--b",
  'Content-Type: image/png; name="hat.png"',
  'Content-Disposition: attachment; filename="hat.png"',
  "Content-Transfer-Encoding: base64",
  "",
  "aGF0",
  "--b--",
  "",
].join("\r\n");

type Sent = { key: string | null; body: Record<string, unknown> };

const db = new PGlite();
const network = vi.fn<typeof fetch>();
const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")].map((spy) => spy.mockImplementation(() => {}));
let sent: Sent[] = [];
let replies: string[] = [];
/** What Resend answers to each send in turn, and then 200. */
let answers: { status: number; name: string }[] = [];

const received = (id = "mail-1", data: object = {}) => ({
  type: "email.received",
  created_at: "2026-12-27T10:00:00Z",
  data: { email_id: id, from: "jane@customer.example", to: ["help@site.example"], cc: [], bcc: [], received_for: [], subject: "My sprite", attachments: [], ...data },
});

async function post(event: object = received(), { signedWith = SECRET, sentAt = Date.now(), headers }: { signedWith?: string; sentAt?: number; headers?: Record<string, string> } = {}) {
  const body = JSON.stringify(event);
  const time = String(Math.floor(sentAt / 1000));
  const signature = createHmac("sha256", Buffer.from(signedWith, "base64")).update(`msg_1.${time}.${body}`).digest("base64");
  const response = await POST(
    new Request("http://site/api/support-mail", { method: "POST", body, headers: headers ?? { "svix-id": "msg_1", "svix-timestamp": time, "svix-signature": `v1,${signature}` } }),
  );
  replies.push(await response.text());
  return response.status;
}
const counted = async () => (await db.query<{ used: number }>("select used from match_limits where key = 'support-mail:everyone'")).rows[0]?.used ?? 0;

beforeEach(async () => {
  await db.exec(`drop table if exists match_limits; ${readFileSync("db/match.sql", "utf8")}`);
  setQuery(async (text, values) => (await db.query<Record<string, unknown>>(text, values)).rows);
  vi.stubEnv("DATABASE_URL", "postgres://unused");
  vi.stubEnv("RESEND_RECEIVING_API_KEY", "re_test");
  vi.stubEnv("RESEND_WEBHOOK_SECRET", `whsec_${SECRET}`);
  vi.stubEnv("SUPPORT_EMAIL", "Help@site.example");
  vi.stubEnv("SUPPORT_FORWARD_TO", OWNER);
  vi.stubEnv("EMAIL_FROM", "Site <mail@site.example>");
  vi.stubGlobal("fetch", network);
  [sent, replies, answers] = [[], [], []];
  logs.forEach((log) => log.mockClear());
  network.mockReset().mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === RAW_URL) return new Response(RAW);
    if (url.startsWith("https://api.resend.com/emails/receiving/")) return Response.json({ id: "mail-1", raw: { download_url: RAW_URL } });
    if (url !== "https://api.resend.com/emails") throw new Error(`unexpected call to ${url}`);
    sent.push({ key: new Headers(init?.headers).get("Idempotency-Key"), body: JSON.parse(String(init?.body)) });
    const answer = answers.shift();
    // Resend's own messages can name the recipient.
    return answer ? Response.json({ statusCode: answer.status, name: answer.name, message: `not to ${OWNER}` }, { status: answer.status }) : Response.json({ id: "sent-1" });
  });
});
afterEach(() => {
  expect(JSON.stringify([replies, logs.map((log) => log.mock.calls)])).not.toContain(OWNER);
  vi.unstubAllEnvs();
});

test("a message reaches the owner with its body and attachment, and a reply goes to the sender", async () => {
  expect(await post()).toBe(200);
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toMatchObject({
    from: "Site <mail@site.example>",
    to: OWNER,
    reply_to: "jane@customer.example",
    subject: "Support mail: My sprite",
    text: expect.stringContaining("It has no hat."),
    html: expect.stringContaining("<p>It has no hat.</p>"),
    attachments: [{ filename: "hat.png", content: "aGF0", content_type: "image/png" }],
  });
});

test.each<[string, Parameters<typeof post>[1]]>([
  ["another secret", { signedWith: Buffer.from("another secret").toString("base64") }],
  ["no signature", { headers: {} }],
  ["an old signature", { sentAt: Date.now() - 60 * 60 * 1000 }],
])("%s is refused before anything is fetched or counted", async (_, options) => {
  expect(await post(received(), options)).toBe(401);
  expect(network).not.toHaveBeenCalled();
  expect((await db.query("select * from match_limits")).rows).toEqual([]);
});

test("mail to another address and other events are ignored", async () => {
  expect(await post(received("mail-1", { to: ["sales@site.example", "help@site.example.evil.example"] }))).toBe(200);
  expect(await post({ ...received(), type: "email.sent" })).toBe(200);
  expect(network).not.toHaveBeenCalled();
});

test("a copy to the support address counts as mail to it", async () => {
  await post(received("mail-1", { to: ["friend@elsewhere.example"], cc: ["Help <HELP@site.example>"] }));
  await post(received("mail-2", { to: ["friend@elsewhere.example"], received_for: ["help@site.example"] }));
  expect(sent).toHaveLength(2);
});

test("a repeated delivery forwards once, also when both arrive together", async () => {
  expect(await Promise.all([post(), post()])).toEqual([200, 200]);
  expect(await post()).toBe(200);
  expect(sent).toHaveLength(1);
  expect(await counted()).toBe(1);
});

test("messages at the same moment can't pass the daily cap, and a refused one isn't fetched", async () => {
  const ids = Array.from({ length: 23 }, (_, i) => `mail-${i}`);
  expect(new Set(await Promise.all(ids.map((id) => post(received(id)))))).toEqual(new Set([200]));
  expect(sent).toHaveLength(20);
  expect(network).toHaveBeenCalledTimes(20 * 3);
  for (const id of ids) await post(received(id)); // repeats don't get around it
  expect(sent).toHaveLength(20);
});

test("a failed send counts for nothing and its retry goes through under the same key", async () => {
  answers = [{ status: 500, name: "application_error" }];
  expect(await post()).toBe(502);
  expect(await counted()).toBe(0);
  expect(await post()).toBe(200);
  expect(await counted()).toBe(1);
  expect(sent.map(({ key }) => key)).toEqual(["support-mail/mail-1", "support-mail/mail-1"]);
  expect(sent[1].body).toEqual(sent[0].body);
});

test("a message Resend won't send, such as one with a program attached, becomes a notice", async () => {
  answers = [{ status: 422, name: "validation_error" }];
  expect(await post()).toBe(200);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ key: "support-mail/mail-1/notice", body: { to: OWNER, text: expect.stringContaining("jane@customer.example") } });
  expect(sent[1].body).not.toHaveProperty("attachments");
});

test("the notice comes in the site's layout, and a sender can't put HTML in it", async () => {
  answers = [{ status: 422, name: "validation_error" }];
  await post(received("mail-1", { from: '"<img src=x>" <jane@customer.example>' }));
  const { subject, text, html } = sent[1].body as Record<string, string>;
  expect(text).toContain('A message from "<img src=x>" <jane@customer.example> couldn\'t be forwarded');
  expect(html).toContain("A message from &quot;&lt;img src=x&gt;&quot; &lt;jane@customer.example&gt; couldn't be forwarded");
  expect(html).toContain(`>${subject}</h1>`);
  expect(html.match(/<img /g)).toHaveLength(1); // the site's name
  expect(html).toContain('href="mailto:support@spritebooth.com"');
});

test("mail Resend took in over its quota isn't asked for again", async () => {
  network.mockResolvedValueOnce(Response.json({ statusCode: 403, name: "email_above_quota", message: "" }, { status: 403 }));
  expect(await post()).toBe(200);
  expect(await post()).toBe(200);
  expect(sent).toEqual([]);
  expect(network).toHaveBeenCalledTimes(1);
  expect(await counted()).toBe(0);
});

test.each(["RESEND_RECEIVING_API_KEY", "RESEND_WEBHOOK_SECRET", "SUPPORT_EMAIL", "SUPPORT_FORWARD_TO", "EMAIL_FROM"])("without %s nothing happens", async (name) => {
  vi.stubEnv(name, "");
  expect(await post()).toBe(503);
  expect(network).not.toHaveBeenCalled();
});
