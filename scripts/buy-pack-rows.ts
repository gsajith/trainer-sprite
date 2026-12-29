// The rows that `npm run buy-pack` leaves in the dev database, and how they go again.
import { randomUUID } from "node:crypto";

/** Resend's own test address, so nothing would bounce if a server did send mail. */
export const newAddress = () => `delivered+buy-pack-${randomUUID().slice(0, 8)}@resend.dev`;
export const isMadeUp = (address: string) => /^delivered\+buy-pack-[0-9a-f]{8}@resend\.dev$/.test(address);

/** What one or more runs made: the addresses they signed in and paid with, their checkouts and the attempts to buy. */
export type Made = { addresses: Iterable<string>; checkouts: Iterable<string>; attempts: Iterable<string> };
export type Query = (text: string, values: unknown[]) => Promise<Record<string, unknown>[]>;

/** Deletes the rows of these runs and no others, and gives how many went. */
export async function clearRows(query: Query, made: Made) {
  const [addresses, checkouts, attempts] = [[...made.addresses], [...made.checkouts], [...made.attempts]];
  if (!addresses.every(isMadeUp) || !checkouts.every((id) => id.startsWith("cs_test_"))) throw new Error("these rows aren't all made up, so none was deleted");
  const packs = "checkout_session = any($1::text[]) or email = any($2::text[]) or member_id in (select id from members where email = any($2::text[]))";
  const gone = async (text: string, values: unknown[]) => (await query(`${text} returning 1`, values)).length;
  return {
    // First, because the database refuses to delete a member who has some.
    sprites: await gone(`delete from sprite_runs where credit_from in (select checkout_session from credit_purchases where ${packs}) or made_by in (select id from members where email = any($2::text[]))`, [checkouts, addresses]),
    packs: await gone(`delete from credit_purchases where ${packs}`, [checkouts, addresses]),
    stages: await gone("delete from checkout_events where attempt = any($1::uuid[])", [attempts]),
    links: await gone("delete from verifications where case when starts_with(identifier, 'magic-link:') then lower(value::json ->> 'email') = any($1::text[]) end", [addresses]),
    members: await gone("delete from members where email = any($1::text[])", [addresses]), // their sessions go with them
  };
}
