// Stripe calls this when a checkout is paid, which also reaches buyers who never come back to the site.
import { addPack, canBuy, reason, signedEvent } from "@/lib/credits";

const reply = (status: number) => new Response(null, { status });

/** Stripe tries again, for up to three days, after any answer but a 2xx. */
export async function POST(request: Request) {
  if (!canBuy()) return reply(503);
  const event = signedEvent(await request.text(), request.headers.get("stripe-signature") ?? "");
  if (!event) return reply(400);
  // The second one is for payment methods that take days, such as a bank transfer. Their first event says unpaid.
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") return reply(200);
  try {
    await addPack(event.data.object);
    return reply(200);
  } catch (error) {
    console.error(`credits for ${event.data.object.id} not added yet: ${reason(error)}`);
    return reply(500);
  }
}
