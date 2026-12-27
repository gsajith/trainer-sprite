const SITE = "http://site.invalid";

/** A path on this site to go to after signing in, or "/". Read the way a browser would, so "/\evil.com" or a tab inside "//" can't leave the site. */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  const url = URL.parse(next, SITE);
  if (url?.origin !== SITE) return "/";
  // Dots can collapse into "//", as in "/.//evil.com", which a browser reads as another site.
  const path = url.pathname + url.search + url.hash;
  return path.startsWith("//") ? "/" : path;
}
