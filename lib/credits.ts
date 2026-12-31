// Credits and the pack that buys them, through Stripe Checkout. The tables are in db/credits.sql.
import Stripe from "stripe";
import { run } from "./match-store";
import { type Pack, PACKS, priceSetting } from "./pack";
import type { Source } from "./visit";

// One Stripe account can sell for several sites, and a webhook hears of every checkout in it.
const SITE = "trainer-sprite";

/** Stripe's price of a pack. */
const priceOf = (pack: Pack) => process.env[priceSetting(pack)];

/** Whether what Stripe reports can be read. Without the signing secret, a buyer who never comes back gets no credits. */
export const hearsStripe = () => !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_WEBHOOK_SECRET;

const hasTestKey = () => !!process.env.STRIPE_SECRET_KEY?.includes("_test_");

/**
 * Whether packs bought with a test card count. Anybody can pay with one, and on the deployed site each credit is a real drawing
 * outside the daily cap. So there a test key sells nothing, and what test cards bought before is worth nothing.
 */
const takesTestCards = () => hasTestKey() && process.env.NODE_ENV !== "production";

/** Selling also needs the price of every pack, so that no key leads nowhere, and the key for the hash that counts a buyer's checkouts (lib/access.ts). What Stripe reports of packs already sold doesn't. */
export const canBuy = () => hearsStripe() && (takesTestCards() || !hasTestKey()) && PACKS.every(priceOf) && !!process.env.TYPESAFE_API_KEY;

const stripe = () =>
  new Stripe(process.env.STRIPE_SECRET_KEY!, { httpClient: Stripe.createFetchHttpClient(), timeout: 10_000, maxNetworkRetries: 1 });

/** What a guest's receipt says, under "Summary". It is the only text of ours that Managed Payments puts there. */
export const RECEIPT = "Sign in to SpriteBooth with this email to use your coins anywhere.";

/** Per address, how often a buyer can have us ask Stripe: on the way to its page and on the way back. */
export const CHECKOUTS = { name: "checkout", most: 40, hours: 1 };

/** Who pays: a member, or a guest by their browser's key (lib/guest.ts). Stripe asks a guest for their address. */
export type Buyer = { id: string; email: string } | { browser: string };

/** Where the buyer pays for a pack. Paying and backing out both lead back to `page`, a path on this site, through app/api/credits/return. `attempt` is the number that the stages of this purchase are counted by (lib/attempts.ts), and `source` is where the visit came from, for the sale. Null when Stripe would charge something else than the page says. */
export async function openCheckout(buyer: Buyer, page: string, pack: Pack, attempt: string, source?: Source): Promise<string | null> {
  const back = `${process.env.BETTER_AUTH_URL}/api/credits/return?next=${encodeURIComponent(page)}&attempt=${attempt}`; // on the only address where they are signed in
  const metadata = { site: SITE, credits: pack.credits, attempt, ...(source && { source: JSON.stringify({ ...source, landing_path: undefined }) }) }; // without the page, because the privacy page says so. Stripe takes 500 characters at most, and this has under 400
  const { url, amount_subtotal, currency } = await stripe().checkout.sessions.create({
    mode: "payment",
    // Stripe is the seller of record and handles sales tax. It refuses some other settings with this on:
    // https://docs.stripe.com/payments/managed-payments/update-checkout#remove-unsupported-parameters
    managed_payments: { enabled: true },
    line_items: [{ price: priceOf(pack), quantity: 1 }],
    ...("browser" in buyer
      ? { metadata: { ...metadata, browser: buyer.browser }, payment_intent_data: { description: RECEIPT } }
      : { metadata, client_reference_id: buyer.id, customer_email: buyer.email }),
    integration_identifier: "credit-pack-qhzvtkwm", // names this checkout in Stripe's dashboard
    success_url: `${back}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: back,
  });
  // The subtotal is before the sales tax, which Stripe adds once it knows where the buyer is.
  if (amount_subtotal !== pack.dollars * 100 || currency !== "usd") {
    console.error(`checkout didn't open: Stripe asks ${amount_subtotal} ${currency} for the pack of ${pack.credits}, and the page says ${pack.dollars * 100} usd`);
    return null;
  }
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

/** Gives a paid pack to its buyer. The webhook and the buyer's return both call this, and a checkout counts once. False while it isn't paid. */
export async function addPack(checkout: Stripe.Checkout.Session): Promise<boolean> {
  if (checkout.payment_status !== "paid") return false;
  await savePack(checkout, false);
  return true;
}

/** Takes back what is unspent of the pack that this payment bought. A credit that a running drawing holds doesn't come back either. */
export async function takePackBack(payment: string | Stripe.PaymentIntent | null): Promise<void> {
  if (!payment) return;
  const { data } = await stripe().checkout.sessions.list({ payment_intent: typeof payment === "string" ? payment : payment.id });
  for (const checkout of data) await savePack(checkout, true);
}

/** Stripe can report a refund before the purchase, or either one again, so the order and the count don't matter. It never changes who holds a pack that is there already. A deleted member, or one from another database, gets nothing. The lock makes it wait for an account that is being deleted, instead of failing on it. */
async function savePack({ id, client_reference_id, customer_details, metadata }: Stripe.Checkout.Session, refunded: boolean) {
  if (metadata?.site !== SITE) return;
  const guest = metadata.browser; // openCheckout put it there, and a buyer can't change it
  const [holder, found] = guest ? ["browser", "(values ($2::text)) guest (id)"] : ["member_id", "members where id = $2 for key share"];
  await run(
    `insert into credit_purchases as p (checkout_session, ${holder}, credits, refunded, email)
     select $1, id, $3, case when $4::boolean then now() end, $5::text from ${found}
     on conflict (checkout_session) do update set refunded = coalesce(p.refunded, excluded.refunded), email = case when excluded.refunded is null then p.email end`,
    [id, guest ?? client_reference_id, Number(metadata.credits), refunded, guest && !refunded ? (customer_details?.email?.toLowerCase() ?? null) : null],
  );
}

/** Moves what guests bought with this member's address to the member, unless the address was never checked. One statement empties the address and the browser, so a pack moves once and that browser alone can't spend it any more. Returns the checkouts that sold them. */
export const claimPacks = async (member: string): Promise<string[]> => {
  const moved = await run(
    `with m as (select id, email from members where id = $1 and "emailVerified" for key share) -- waits for an account that is being deleted
     update credit_purchases p set member_id = m.id, browser = null, email = null from m where p.member_id is null and p.email = lower(m.email) returning p.checkout_session`,
    [member],
  );
  return moved.map(({ checkout_session }) => String(checkout_session));
};

/** Whether a holder in $1 has the pack p. A holder is a member's id or a guest's key (lib/guest.ts), and a key is twice as long as an id, so none is ever both. */
export const HELD = "coalesce(p.member_id, p.browser) = any($1::text[])";

/**
 * The credits that the holders $1 can spend, a row for each: its pack, its number there and when it was bought. Packs count
 * only while the server has a key of the same kind, so what a test card bought is worth nothing on a server with the live key, or on the deployed site.
 */
export const unspentCredits = () =>
  `select p.checkout_session as pack, n, p.bought from credit_purchases p, generate_series(1, p.credits) n
   where ${HELD} and p.refunded is null and starts_with(p.checkout_session, '${takesTestCards() ? "cs_test_" : "cs_live_"}')
     and not exists (select from sprite_runs where credit_from = p.checkout_session and credit_slot = n)`;

export async function creditBalance(...holders: string[]): Promise<number> {
  const [row] = await run(`select count(*) as balance from (${unspentCredits()}) unspent`, [holders]);
  return Number(row.balance);
}

/** What may be logged of an error: Stripe's messages can quote the request. */
export const reason = (error: unknown) =>
  error instanceof Stripe.errors.StripeError ? `${error.type} ${error.code ?? ""} ${error.requestId ?? ""}`.trim() : "no answer from the database or Stripe";
