// One-off: clears what runs of `npm run buy-pack` left in the dev database before they cleared up after themselves.
//
//   node scripts/clear-buy-pack.ts          says what would go
//   node scripts/clear-buy-pack.ts --yes    deletes it
//
// It takes the database and Stripe's test key of .env.local, whatever the shell has, and leaves runs of the last hour alone, because
// another worker's can be on its way. Stripe knows which checkouts and attempts belong to the made-up members.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import Stripe from "stripe";
import { clearRows, isMadeUp } from "./buy-pack-rows.ts";
import { checkDatabase, checkStripe, CouldNotRunError, exitCode } from "./preflight.ts";

const HOUR = 3600;

async function main() {
  const settings = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
  const key = settings.STRIPE_SECRET_KEY;
  if (!key?.startsWith("sk_test_") && !key?.startsWith("rk_test_")) throw new CouldNotRunError("could not run: STRIPE_SECRET_KEY isn't a test key");
  await Promise.all([checkDatabase(settings.DATABASE_URL), checkStripe(key)]);
  const sql = neon(settings.DATABASE_URL!);

  const members = (await sql.query(`select id, email, extract(epoch from "createdAt")::float as made from members where email like 'delivered+buy-pack-%' and "createdAt" < now() - interval '1 hour'`)).filter(({ email }) => isMadeUp(String(email)));
  if (!members.length) return console.log("No made-up members from more than an hour ago.");
  const [ids, addresses] = [new Set(members.map(({ id }) => String(id))), new Set(members.map(({ email }) => String(email)))];

  const sessions: Stripe.Checkout.Session[] = [];
  const since = Math.floor(Math.min(...members.map(({ made }) => Number(made)))) - HOUR;
  for await (const session of new Stripe(key).checkout.sessions.list({ limit: 100, created: { gte: since } })) if (session.metadata?.site === "trainer-sprite") sessions.push(session);
  const theirs = sessions.filter(({ client_reference_id, customer_details }) => ids.has(client_reference_id ?? "") || addresses.has(customer_details?.email?.toLowerCase() ?? ""));
  // A guest who backed out left no address, but the same browser paid for another pack.
  const browsers = new Set(theirs.flatMap(({ metadata }) => metadata?.browser ?? []));
  const all = sessions.filter((session) => theirs.includes(session) || browsers.has(session.metadata?.browser ?? ""));
  const made = { addresses, checkouts: all.map(({ id }) => id), attempts: all.flatMap(({ metadata }) => metadata?.attempt ?? []) };

  // A pack or a sprite among them that belongs to any other address would mean that the match above is wrong.
  const others = await sql.query(
    `select p.email, m.email as member, maker.email as maker from credit_purchases p left join members m on m.id = p.member_id
     left join sprite_runs r on r.credit_from = p.checkout_session left join members maker on maker.id = r.made_by where p.checkout_session = any($1::text[])`,
    [made.checkouts],
  );
  if (others.some((row) => [row.email, row.member, row.maker].some((address) => address && !isMadeUp(String(address))))) throw new Error("a row of another address is among them, so none was deleted");

  console.log(`${addresses.size} made-up members with ${made.checkouts.length} checkouts`);
  if (!process.argv.includes("--yes")) return console.log("Nothing deleted. Add --yes to delete them, with their packs, sprites and stages.");
  const gone = await clearRows((text, values) => sql.query(text, values), made);
  console.log(`Deleted: ${Object.entries(gone).map(([what, count]) => `${count} ${what}`).join(", ")}`);
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`clear-buy-pack: ${error instanceof CouldNotRunError ? error.message : error instanceof Error ? error.name : "failed"}`); // others can quote the address
    process.exitCode = exitCode(error);
  });
