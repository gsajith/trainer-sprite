// The cookies of a visitor without an account. The first tells browsers apart (VISITOR_COOKIE in lib/access.ts), the other holds a guest's credits.
// Whoever has that one's value can spend them, so only its hash leaves the browser's own requests.
import { createHash, randomBytes } from "node:crypto";
import { VISITOR_COOKIE_DAYS } from "./sprite-api";

export const visitorCookieSettings = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const, // with strict, a visitor who follows a link here would look new and get a new value
  maxAge: 60 * 60 * 24 * VISITOR_COOKIE_DAYS, // from the last visit, so it outlasts every guest's sprite, which goes after 30 days. A member's has no end and is found by their account. A browser away for longer counts as new for the free sprite (docs/spend-paths.md)
});

/** The cookies of a request, as Next.js gives them. */
type Jar = { get(name: string): { value: string } | undefined };

/** With this prefix browsers refuse the cookie from another subdomain, but also from a dev server without https. */
export const guestCookie = () => (process.env.NODE_ENV === "production" ? "__Host-coins" : "coins");

/** Not "strict": the buyer comes back from Stripe's page. */
export const guestCookieSettings = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 400, // the longest browsers allow, from the last visit to a page that renews it (proxy.ts)
});

/** The cookie's value, or undefined when there is none or it isn't one of ours. */
export function guestValue(jar: Jar): string | undefined {
  const value = jar.get(guestCookie())?.value;
  return value && /^[\w-]{43}$/.test(value) ? value : undefined;
}

export const newGuestValue = () => randomBytes(32).toString("base64url");

/** What the database and Stripe know the browser by. No secret of ours is in it, because a new one would lose what people paid for, and nobody can guess 32 random bytes. */
export const keyOfGuest = (value: string) => createHash("sha256").update(value).digest("hex");

/** Undefined for a browser that never opened a checkout as a guest. */
export function guestKey(jar: Jar): string | undefined {
  const value = guestValue(jar);
  return value && keyOfGuest(value);
}
