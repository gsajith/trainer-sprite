// Where Stripe sends a buyer after paying, and one who backs out, whose address has no session_id. The webhook can be late, so this adds the credits too.
import { cookies } from "next/headers";
import { visitorKey } from "@/lib/access";
import { member } from "@/lib/auth/auth";
import { safeNext } from "@/lib/auth/safe-next";
import { isAttempt, note, notePaid } from "@/lib/attempts";
import { addPack, canBuy, CHECKOUTS, findCheckout, reason } from "@/lib/credits";
import { guestValue } from "@/lib/guest";
import { take } from "@/lib/match-store";
import { COINS_ADDED, COINS_PAGE, COINS_WAIT, PRICING_PAGE } from "@/lib/pack";

/** The checkout comes from Stripe and names its buyer, so a made-up id, or somebody else's, gives the visitor nothing. The home page and the page of packs hear that the pack was added. The page with the prices leaves the thanks to the page of packs. A payment that is still waited for leads to the home page from all three. */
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
  const from = safeNext(query.get("next"));
  const page = id && from === PRICING_PAGE ? COINS_PAGE : from;
  const hears = id && (page === "/" || page === COINS_PAGE);
  const attempt = query.get("attempt");
  const wait = `/?${COINS_WAIT}${isAttempt(attempt) ? `&attempt=${attempt}` : ""}`; // the page waits only for the attempt that its tab left with
  return new Response(null, { status: 303, headers: { Location: !hears ? page : added ? `${page}?${COINS_ADDED}` : wait } });
}
