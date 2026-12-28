import { randomUUID } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { VISITOR_COOKIE } from "@/lib/access";

/** Gives every browser a random value of its own, so that a visitor who comes back finds their sprite. */
export function proxy(request: NextRequest) {
  const response = NextResponse.next();
  response.cookies.set(VISITOR_COOKIE, request.cookies.get(VISITOR_COOKIE)?.value || randomUUID(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // with strict, a visitor who follows a link here would look new and get a new value
    maxAge: 60 * 60 * 24 * 60, // from the last visit, so it outlasts every sprite, which goes after 30 days. A browser away for longer counts as new for the free sprite (docs/spend-paths.md)
  });
  return response;
}

export const config = { matcher: "/" };
