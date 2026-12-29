// Where Stripe sends a buyer after paying, and one who backs out, whose address has no session_id. The webhook can be late, so this adds the credits too.
import { cookies } from "next/headers";
import { visitorKey } from "@/lib/access";
import { member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { note, notePaid } from "@/lib/attempts";
import { addPack, canBuy, CHECKOUTS, findCheckout, reason } from "@/lib/credits";
import { guestValue } from "@/lib/guest";
import { take } from "@/lib/match-store";
import { COINS_ADDED, COINS_PAGE, COINS_WAIT } from "@/lib/pack";

/** The checkout comes from Stripe and names its buyer, so a made-up id, or somebody else's, gives the visitor nothing. The home page and the page of packs hear whether the pack was added: on the first only a buyer who paid gets a sprite started by itself, and the second says what came. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const id = query.get("session_id");
  let added = false;
  if (id && canBuy()) {
    try {
      const mayAsk = ((await member(request.headers)) || guestValue(await cookies())) && (await take(CHECKOUTS, visitorKey(request.headers)));
      if (mayAsk) {
        const checkout = await findCheckout(id);
        added = await addPack(checkout);
        if (added) notePaid(checkout);
      }
    } catch (error) {
      console.error(`credits not added on return, so the webhook has to: ${reason(error)}`);
    }
  }
  // Not from Stripe but from the address, so it counts only for an attempt that opened a checkout.
  if (!added) note(query.get("attempt"), id ? [{ stage: "back", detail: "paid" }, { stage: "unconfirmed" }] : [{ stage: "back", detail: "cancelled" }], "checkout");
  const page = safeNext(query.get("next"));
  return new Response(null, { status: 303, headers: { Location: id && (page === "/" || page === COINS_PAGE) ? `${page}?${added ? COINS_ADDED : COINS_WAIT}` : page } });
}
