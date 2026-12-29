import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";
import { SCHEMA } from "@/lib/test-schema";
import { clearRows, newAddress } from "./buy-pack-rows.ts";

const db = new PGlite();
const query = async (text: string, values: unknown[]) => (await db.query<Record<string, unknown>>(text, values)).rows;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A member with a session, an emailed link, a pack from a checkout, a sprite of it and another they made for free, and one stage. */
async function buyer(n: number, email: string) {
  await query(`insert into members (id, name, email, "emailVerified") values ($1, '', $2, true)`, [`member ${n}`, email]);
  await query(`insert into sessions (id, token, "userId", "expiresAt", "updatedAt") values ($1, $1, $2, now(), now())`, [`session ${n}`, `member ${n}`]);
  await query(`insert into verifications (id, identifier, value, "expiresAt") values ($1, $2, $3, now())`, [`link ${n}`, `magic-link:${n}`, JSON.stringify({ email })]);
  await query("insert into credit_purchases (checkout_session, member_id, credits) values ($1, $2, 10)", [`cs_test_${n}`, `member ${n}`]);
  await query("insert into sprite_runs (id, visitor, problem, credit_from, credit_slot) values ($1, 'v', 'failed', $2, 1)", [uuid(n), `cs_test_${n}`]);
  await query("insert into sprite_runs (id, visitor, problem, made_by) values ($1, 'v', 'failed', $2)", [uuid(n + 100), `member ${n}`]);
  await query("insert into checkout_events (attempt, stage, detail) values ($1, 'start', 'again')", [uuid(n)]);
}
const TABLES = ["members", "sessions", "verifications", "credit_purchases", "sprite_runs", "checkout_events"];
const left = async () => Object.fromEntries(await Promise.all(TABLES.map(async (table) => [table, Number((await query(`select count(*) as n from ${table}`, []))[0].n)])));

test("a run deletes its own members, packs, sprites and stages, and nobody else's", async () => {
  await db.exec(SCHEMA);
  const [mine, other] = [newAddress(), newAddress()];
  await buyer(1, mine);
  await buyer(2, other); // another worker's run at the same moment
  await buyer(3, "ada@example.com");
  // A guest's pack that no account got. A refund emptied its address, so only the checkout tells whose it is.
  for (const n of [4, 5]) await query("insert into credit_purchases (checkout_session, browser, credits, refunded) values ($1, 'guest', 10, now())", [`cs_test_${n}`]);
  const gone = await clearRows(query, { addresses: [mine], checkouts: ["cs_test_1", "cs_test_4"], attempts: [uuid(1)] });
  expect(gone).toEqual({ sprites: 2, packs: 2, stages: 1, links: 1, members: 1 });
  expect(await left()).toEqual({ members: 2, sessions: 2, verifications: 2, credit_purchases: 3, sprite_runs: 4, checkout_events: 2 });
  expect(await query("select email from members order by id", [])).toEqual([{ email: other }, { email: "ada@example.com" }]);
});

test.each([
  ["a real address", { addresses: ["ada@example.com"], checkouts: [], attempts: [] }],
  ["a real checkout", { addresses: [], checkouts: ["cs_live_1"], attempts: [] }],
])("%s among them stops it, and nothing goes", async (_, made) => {
  const before = await left();
  await expect(clearRows(query, made)).rejects.toThrow("none was deleted");
  expect(await left()).toEqual(before);
});
