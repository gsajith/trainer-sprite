// The Match tab is private: its reference sprites aren't ours to publish.
import { createHmac, timingSafeEqual } from "node:crypto";

/** The files in api/. */
export type PythonFunction = "draw" | "finish";

export const ACCESS_COOKIE = "match-access";
/** A random value that tells browsers apart, set by proxy.ts. */
export const VISITOR_COOKIE = "visitor";

/** Whether the server has the key for the hashes below and a database. No page can draw or count a limit without them. */
export const hasBasics = () => !!process.env.TYPESAFE_API_KEY && !!process.env.DATABASE_URL;

/** False while the Match tab lacks any of its settings. The rest of the site needs no access code. */
export const isSetUp = () => hasBasics() && !!process.env.MATCH_ACCESS_CODE;

// The access code is short enough to guess, so it can't be the key for a hash. The API key can: it
// is long and random, and a hash doesn't give it away.
const keyed = (purpose: string, text: string) =>
  createHmac("sha256", process.env.TYPESAFE_API_KEY!).update(`${purpose}:${text}`).digest();

export const isAccessCode = (code: string) =>
  timingSafeEqual(keyed("code", code), keyed("code", process.env.MATCH_ACCESS_CODE!));

/** What the cookie holds. Unlike the code it can't be guessed, and a new code makes it stop working. */
export const accessToken = () => keyed("cookie", process.env.MATCH_ACCESS_CODE!).toString("hex");

export function hasAccess(token: string | undefined): boolean {
  return isSetUp() && !!token && timingSafeEqual(keyed("token", token), keyed("token", accessToken()));
}

/** What our own server shows one of its Python functions, which makes the same one. A new TYPESAFE_API_KEY changes it on both sides. */
export const functionToken = (name: PythonFunction) => keyed(name, "server").toString("hex");

/** Which browser a run belongs to: a keyed hash of its cookie. Not its address, which people at one place share. */
export const browserKey = (cookie: string) => keyed("browser", cookie).toString("hex");

/** A keyed hash of the visitor's address. IPv6 counts by its /64, which one visitor usually has whole. */
export function visitorKey(headers: Headers): string {
  // Vercel sets this header itself, so a visitor can't choose it.
  const ip = headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
  return keyed("visitor", network(ip)).toString("hex");
}

/** Whose free sprite a visitor gets: their address's, and lib/runs.ts counts their browser too. On a dev server everyone has the same one, so there a private window has a free sprite of its own. */
export const freeSpriteKey = (browser: string, headers: Headers) => (process.env.NODE_ENV === "development" ? browserKey(browser) : visitorKey(headers));

function network(ip: string): string {
  if (!ip.includes(":")) return ip;
  if (ip.includes(".")) return ip.slice(ip.lastIndexOf(":") + 1); // an IPv4 address written as IPv6
  const [head, tail] = ip.split("::").map((part) => part.split(":").filter(Boolean));
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head;
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":");
}
