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

/** Adds a paid pack to its member's balance. The webhook and the buyer's return both call this, and a checkout counts once. */
export async function addPack({ id, payment_status, client_reference_id, metadata }: Stripe.Checkout.Session): Promise<void> {
  if (metadata?.site !== SITE || payment_status !== "paid") return;
  // One statement, so the purchase and the balance can't come apart. A deleted member, or one from another database, gets nothing.
  await run(
    `with bought as (
       insert into credit_purchases (checkout_session, member_id, credits) select $1, id, $3 from members where id = $2
       on conflict do nothing returning member_id, credits
     )
     insert into credit_balances as b (member_id, balance) select member_id, credits from bought
     on conflict (member_id) do update set balance = b.balance + excluded.balance`,
    [id, client_reference_id, Number(metadata.credits)],
  );
}

export async function creditBalance(member: string): Promise<number> {
  const [row] = await run("select balance from credit_balances where member_id = $1", [member]);
  return row ? Number(row.balance) : 0;
}

/** What may be logged of an error: Stripe's messages can quote the request. */
export const reason = (error: unknown) =>
  error instanceof Stripe.errors.StripeError ? `${error.type} ${error.code ?? ""} ${error.requestId ?? ""}`.trim() : "no answer from the database or Stripe";
