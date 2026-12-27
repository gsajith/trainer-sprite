// Where Stripe sends a buyer after paying. The webhook can be late, so this adds the credits too.
import { member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { addPack, canBuy, findCheckout, reason } from "@/lib/credits";

/** The checkout comes from Stripe and names its member, so a made-up id, or somebody else's, gives the visitor nothing. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const id = query.get("session_id");
  if (id && canBuy() && (await member(request.headers))) {
    try {
      await addPack(await findCheckout(id));
    } catch (error) {
      console.error(`credits not added on return, so the webhook has to: ${reason(error)}`);
    }
  }
  return new Response(null, { status: 303, headers: { Location: safeNext(query.get("next")) } });
}
