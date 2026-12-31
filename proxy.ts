import { randomUUID } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { VISITOR_COOKIE } from "@/lib/access";
import { guestCookie, guestCookieSettings, guestValue, visitorCookieSettings } from "@/lib/guest";

/** Gives every browser a random value of its own, so that a visitor who comes back finds their sprite. A guest who bought credits has a second one (lib/guest.ts). */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  const visitor = request.cookies.get(VISITOR_COOKIE)?.value;
  // Next.js shows a cookie set here to the same request. A press on a pack is a POST and has to see whether the browser itself keeps cookies (app/actions.ts).
  if (visitor || request.method !== "POST") response.cookies.set(VISITOR_COOKIE, visitor || randomUUID(), visitorCookieSettings());
  const guest = guestValue(request.cookies);
  if (guest) response.cookies.set(guestCookie(), guest, guestCookieSettings()); // for longer, so that paid credits don't go while the browser keeps coming back
  return response;
}

/** The pages that a visitor can start or buy from. */
export const config = { matcher: ["/", "/coins", "/pricing"] };
