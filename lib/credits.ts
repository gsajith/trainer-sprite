// Credits and the pack that buys them, through Stripe Checkout. The tables are in db/credits.sql.
import Stripe from "stripe";
import { run } from "./match-store";
import { PACK } from "./pack";

// One Stripe account can sell for several sites, and a webhook hears of every checkout in it.
const SITE = "trainer-sprite";

/** False while the server lacks a setting. The signing secret counts too: without it, a buyer who never comes back gets no credits. */
export const canBuy = () => !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_PRICE_ID && !!process.env.STRIPE_WEBHOOK_SECRET;

const stripe = () =>
  new Stripe(process.env.STRIPE_SECRET_KEY!, { httpClient: Stripe.createFetchHttpClient(), timeout: 10_000, maxNetworkRetries: 1 });

/** Where the member pays for one pack. Paying and backing out both lead back to `page`, a path on this site. */
export async function openCheckout(member: { id: string; email: string }, page: string): Promise<string> {
  const site = process.env.BETTER_AUTH_URL; // the only address where they are signed in
  const { url } = await stripe().checkout.sessions.create({
    mode: "payment",
    // Stripe is the seller of record and handles sales tax. It refuses some other settings with this on:
    // https://docs.stripe.com/payments/managed-payments/update-checkout#remove-unsupported-parameters
    managed_payments: { enabled: true },
    line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
    client_reference_id: member.id,
    customer_email: member.email,
    metadata: { site: SITE, credits: PACK.credits },
    integration_identifier: "credit-pack-qhzvtkwm", // names this checkout in Stripe's dashboard
    success_url: `${site}/api/credits/return?session_id={CHECKOUT_SESSION_ID}&next=${encodeURIComponent(page)}`,
    cancel_url: `${site}${page}`,
  });
  return url!; // a page of Stripe's own always has one
}

export const findCheckout = (id: string) => stripe().checkout.sessions.retrieve(id);

/** Null unless Stripe signed it within the last 5 minutes. */
export function signedEvent(body: string, signature: string): Stripe.Event | null {
  try {
    return stripe().webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return null;
  }
}

/** Gives a paid pack to its member. The webhook and the buyer's return both call this, and a checkout counts once. */
export async function addPack(checkout: Stripe.Checkout.Session): Promise<void> {
  if (checkout.payment_status === "paid") await savePack(checkout, false);
}

/** Takes back what is unspent of the pack that this payment bought. A credit that a running drawing holds doesn't come back either. */
export async function takePackBack(payment: string | Stripe.PaymentIntent | null): Promise<void> {
  if (!payment) return;
  const { data } = await stripe().checkout.sessions.list({ payment_intent: typeof payment === "string" ? payment : payment.id });
  for (const checkout of data) await savePack(checkout, true);
}

/** Stripe can report a refund before the purchase, or either one again, so the order and the count don't matter. A deleted member, or one from another database, gets nothing. The lock makes it wait for an account that is being deleted, instead of failing on it. */
async function savePack({ id, client_reference_id, metadata }: Stripe.Checkout.Session, refunded: boolean) {
  if (metadata?.site !== SITE) return;
  await run(
    `insert into credit_purchases as p (checkout_session, member_id, credits, refunded)
     select $1, id, $3, case when $4::boolean then now() end from members where id = $2 for key share
     on conflict (checkout_session) do update set refunded = coalesce(p.refunded, excluded.refunded)`,
    [id, client_reference_id, Number(metadata.credits), refunded],
  );
}

/**
 * The credits that member $1 can spend, a row for each: its pack, its number there and when it was bought. Packs count
 * only while the server has a key of the same kind, so what a test card bought is worth nothing on a server with the live key.
 */
export const unspentCredits = () =>
  `select p.checkout_session as pack, n, p.bought from credit_purchases p, generate_series(1, p.credits) n
   where p.member_id = $1 and p.refunded is null and starts_with(p.checkout_session, '${process.env.STRIPE_SECRET_KEY?.includes("_test_") ? "cs_test_" : "cs_live_"}')
     and not exists (select from sprite_runs where credit_from = p.checkout_session and credit_slot = n)`;

export async function creditBalance(member: string): Promise<number> {
  const [row] = await run(`select count(*) as balance from (${unspentCredits()}) unspent`, [member]);
  return Number(row.balance);
}

/** What may be logged of an error: Stripe's messages can quote the request. */
export const reason = (error: unknown) =>
  error instanceof Stripe.errors.StripeError ? `${error.type} ${error.code ?? ""} ${error.requestId ?? ""}`.trim() : "no answer from the database or Stripe";
