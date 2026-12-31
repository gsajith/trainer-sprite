// What PostHog's script in the browser sends goes through here, because ad blockers drop requests to PostHog's own address.
// A handler and not a rewrite: a rewrite would also pass on the site's cookies, which sign a member in and hold a guest's credits, and the visitor's IP address.
import { fromElsewhere } from "@/lib/generator";
import { EVENTS } from "@/lib/posthog-stages";

const ASSETS = "https://us-assets.i.posthog.com";

/** Only what lib/posthog.ts needs, so that no page of PostHog's opens under this site's address. */
const SENDS = new Set(["e", "i/v0/e", "s"]);

type Context = { params: Promise<{ path: string[] }> };

async function pass(address: string, request: Request, init?: RequestInit) {
  const key = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!key) return new Response(null, { status: 404 });
  try {
    const answer = await fetch(address + new URL(request.url).search, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) });
    return new Response(await answer.arrayBuffer(), { status: answer.status, headers: { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response(null, { status: 502 }); // the script tries again
  }
}

/** The country that the host names for this visitor, for the page to put on its events. PostHog can't tell it, because it never gets the address. */
function country(request: Request) {
  const found = request.headers.get("x-vercel-ip-country") ?? "";
  return Response.json(/^[A-Z]{2}$/.test(found) ? { country: found } : {}, { headers: { "Cache-Control": "no-store" } });
}

/** The project's settings, such as whether recordings are on. */
export async function GET(request: Request, { params }: Context) {
  const path = (await params).path.join("/");
  if (path === "country" && process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN) return country(request);
  if (path !== `array/${process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN}/config`) return new Response(null, { status: 404 });
  return pass(`${ASSETS}/${path}`, request);
}

/** Events and recordings. */
export async function POST(request: Request, { params }: Context) {
  const path = (await params).path.join("/");
  if (!SENDS.has(path)) return new Response(null, { status: 404 });
  if (fromElsewhere(request.headers)) return new Response(null, { status: 403 });
  return pass(`${EVENTS}/${path}/`, request, { method: "POST", body: await request.arrayBuffer(), headers: { "Content-Type": request.headers.get("content-type") ?? "text/plain" } });
}
