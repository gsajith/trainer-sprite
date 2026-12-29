// Tells a run that couldn't start from one that failed. A check that finds the database or Stripe away, or a page that
// won't open, exits with COULD_NOT_RUN, which says nothing about the code. scripts/screens.ts exits with it too.
//
// `node scripts/preflight.ts` checks the database of .env.local, before `npm run at-once`, which uses no other service.
//
// The messages can end up in a public comment, so they never quote the error: that can have the address in it.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import Stripe from "stripe";

export const COULD_NOT_RUN = 2;
export class CouldNotRunError extends Error {}

/** What a failed run exits with. */
export const exitCode = (error: unknown) => (error instanceof CouldNotRunError ? COULD_NOT_RUN : 1);

export async function checkDatabase(address: string | undefined) {
  if (!address) throw new CouldNotRunError("could not run: there is no DATABASE_URL");
  try {
    await neon(address, { fetchOptions: { signal: AbortSignal.timeout(10_000) } }).query("select 1");
  } catch {
    throw new CouldNotRunError("could not run: the database doesn't answer");
  }
}

/** `options` is for a test, to ask another address. */
export async function checkStripe(key: string, options: Stripe.StripeConfig = {}) {
  try {
    await new Stripe(key, { timeout: 10_000, maxNetworkRetries: 1, ...options }).checkout.sessions.list({ limit: 1 });
  } catch {
    throw new CouldNotRunError("could not run: Stripe doesn't answer, or refuses the key");
  }
}

/** Opens a page, once more when that takes too long. A busy machine is the usual reason, and says nothing about the page. */
export async function openTwice(open: () => Promise<unknown>) {
  try {
    await open();
  } catch {
    await open().catch(() => {
      throw new CouldNotRunError("could not run: a page didn't open, twice");
    });
  }
}

if (import.meta.main)
  checkDatabase(existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")).DATABASE_URL : undefined).catch((error: Error) => {
    console.error(error.message);
    process.exitCode = exitCode(error);
  });
