// Calls the Python functions in api/ from the site's own server. Only on Vercel: `next dev` doesn't run them.
import { functionToken, type PythonFunction } from "./access";
import { SafeError } from "./safe-error";

const MAX_BYTES = 4_500_000; // Vercel turns away a larger request

/** What tells something of the photo goes in the body or `headers`, never in the address, which a host can log. The reply is null when it isn't JSON, as when the function was stopped. */
export async function callPython(name: PythonFunction, body: Buffer, seconds: number, headers: Record<string, string> = {}): Promise<{ status: number; reply: unknown }> {
  if (body.length > MAX_BYTES) throw new SafeError(`${name}: the request is too large to send`);
  // The production address is public. A deployment's own address asks for a Vercel login.
  const response = await fetch(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/api/${name}`, {
    method: "POST",
    headers: { ...headers, Authorization: `Bearer ${functionToken(name)}`, "Content-Type": "application/octet-stream" },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(seconds * 1000),
    redirect: "error", // never carry the key to another address
  });
  return { status: response.status, reply: await response.json().catch(() => null) };
}
