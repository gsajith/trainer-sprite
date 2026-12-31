import { randomUUID } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { VISITOR_COOKIE } from "@/lib/access";
import { guestCookie, guestCookieSettings, guestValue, visitorCookieSettings } from "@/lib/guest";

/** Gives every browser a random value of its own, so that a visitor who comes back finds their sprite. A guest who bought credits has a second one (lib/guest.ts). */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  response.cookies.set(VISITOR_COOKIE, request.cookies.get(VISITOR_COOKIE)?.value || randomUUID(), visitorCookieSettings());
  const guest = guestValue(request.cookies);
  if (guest) response.cookies.set(guestCookie(), guest, guestCookieSettings()); // for longer, so that paid credits don't go while the browser keeps coming back
  return response;
}

/** The pages that a visitor can start or buy from. */
export const config = { matcher: ["/", "/coins"] };
