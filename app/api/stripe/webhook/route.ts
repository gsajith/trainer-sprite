// Stripe calls this when a checkout is paid, which also reaches buyers who never come back to the site, and when the money goes back.
import type Stripe from "stripe";
import { notePaid } from "@/lib/attempts";
import { addPack, hearsStripe, reason, signedEvent, takePackBack } from "@/lib/credits";

const reply = (status: number) => new Response(null, { status });

/** Stripe tries again, for up to three days, after any answer but a 2xx. */
export async function POST(request: Request) {
  if (!hearsStripe()) return reply(503);
  const event = signedEvent(await request.text(), request.headers.get("stripe-signature") ?? "");
  if (!event) return reply(400);
  try {
    await handle(event);
    return reply(200);
  } catch (error) {
    console.error(`${event.type} ${event.id} not handled yet: ${reason(error)}`);
    return reply(500);
  }
}

async function handle(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": // for payment methods that take days, such as a bank transfer. Their first event says unpaid
      if (await addPack(event.data.object)) notePaid(event.data.object);
      return;
    case "charge.refunded": // a part of the price counts too
      return takePackBack(event.data.object.payment_intent);
    case "charge.dispute.closed":
      if (event.data.object.status === "lost") return takePackBack(event.data.object.payment_intent);
  }
}
