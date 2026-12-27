import { auth, canSignIn, kind } from "@/lib/auth/auth";
import { readUpTo } from "@/lib/upload";

// All the site uses of Better Auth. Its other endpoints, and those an upgrade adds, don't exist here. An emailed link
// isn't among them: app/sign-in/link uses it, after a click.
const OPEN = ["/sign-in/magic-link", "/sign-in/social", "/callback/google", "/sign-out"].map((path) => `/api/auth${path}`);
const MOST_BYTES = 4096;

async function answer(request: Request): Promise<Response> {
  if (!canSignIn()) return new Response(null, { status: 503 });
  if (!OPEN.includes(new URL(request.url).pathname)) return new Response(null, { status: 404 });
  const { url, method, headers } = request;
  const body = method === "POST" ? await readUpTo(request, MOST_BYTES) : undefined; // Google's way back is a GET
  if (body === null) return new Response(null, { status: 413 });
  try {
    return await auth().handler(new Request(url, { method, headers, body: body && new Uint8Array(body) }));
  } catch (error) {
    console.error(`sign-in failed: ${kind(error)}`);
    return new Response(null, { status: 500 });
  }
}

export { answer as GET, answer as POST };
