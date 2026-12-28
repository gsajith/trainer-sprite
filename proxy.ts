import { randomUUID } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { VISITOR_COOKIE } from "@/lib/access";
import { guestCookie, guestCookieSettings, guestValue } from "@/lib/guest";
import { VISITOR_COOKIE_DAYS } from "@/lib/sprite-api";

/** Gives every browser a random value of its own, so that a visitor who comes back finds their sprite. A guest who bought credits has a second one (lib/guest.ts). */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  response.cookies.set(VISITOR_COOKIE, request.cookies.get(VISITOR_COOKIE)?.value || randomUUID(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // with strict, a visitor who follows a link here would look new and get a new value
    maxAge: 60 * 60 * 24 * VISITOR_COOKIE_DAYS, // from the last visit, so it outlasts every sprite, which goes after 30 days. A browser away for longer counts as new for the free sprite (docs/spend-paths.md)
  });
  const guest = guestValue(request.cookies);
  if (guest) response.cookies.set(guestCookie(), guest, guestCookieSettings()); // for longer, so that paid credits don't go while the browser keeps coming back
  return response;
}

export const config = { matcher: "/" };
