import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setQuery } from "@/lib/match-store";
import { claimSprites, endRun, startRun } from "@/lib/runs";
import { SCHEMA } from "@/lib/test-schema";
import { deleteAccount } from "./actions";
import AccountPage from "./page";
import { warning } from "./warning";

const ADA = { id: "ada", email: "ada@example.com" };
let signedIn: typeof ADA | null;
const signOut = vi.fn(async () => {});
vi.mock("@/lib/auth/auth", () => ({ member: async () => signedIn, auth: () => ({ api: { signOut } }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/account",
  useSearchParams: () => new URLSearchParams(),
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
}));

const db = new PGlite();
const query = async (text: string, values: unknown[]) => (await db.query<Record<string, unknown>>(text, values)).rows;
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
const page = async () => renderToStaticMarkup(await AccountPage());
const goneTo = (work: Promise<unknown>) => work.then((answer) => answer, (error: Error) => error.message);
const TABLES = ["members", "sessions", "accounts", "verifications", "credit_purchases", "sprite_runs", "free_spend", "match_limits"];
const everything = async () => Object.fromEntries(await Promise.all(TABLES.map(async (table) => [table, await query(`select * from ${table}`, [])] as const)));

const start = async (member?: string, mayPay = false) => {
  const run = randomUUID();
  expect(await startRun(run, `browser of ${run}`, mayPay ? "an address without a free sprite" : randomUUID(), undefined, member, mayPay ? [member!] : [])).toBeNull();
  return run;
};
const PICTURE = { sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost: 0.07 };
const draw = async (...args: Parameters<typeof start>) => {
  const run = await start(...args);
  await endRun(run, PICTURE, `fingerprint of ${run}`);
  return run;
};

beforeEach(async () => {
  await db.exec(SCHEMA);
  for (const who of ["ada", "bob"])
    await db.exec(`
      insert into members (id, name, email, "emailVerified") values ('${who}', '', '${who}@example.com', true);
      insert into sessions (id, "expiresAt", token, "updatedAt", "userId") values ('${who} 1', now() + interval '1 day', '${who} 1', now(), '${who}'), ('${who} 2', now() + interval '1 day', '${who} 2', now(), '${who}');
      insert into accounts (id, "accountId", "providerId", "userId", "updatedAt") values ('${who}', 'google ${who}', 'google', '${who}', now());
      insert into verifications (id, identifier, value, "expiresAt") values ('link ${who}', 'magic-link:${who}', '{"email":"${who.toUpperCase()}@example.com"}', now() + interval '5 minutes');
      insert into credit_purchases (checkout_session, member_id, credits) values ('cs_test_${who === "ada" ? 1 : 2}', '${who}', 10)`);
  await db.exec(`insert into verifications (id, identifier, value, "expiresAt") values ('google', 'a sign-in on its way', 'not an address', now() + interval '5 minutes')`);
  await db.exec("insert into sprite_runs (id, visitor, sprite, free_for, free_slot) values (gen_random_uuid(), 'the first', 'png', 'an address without a free sprite', 1)");
  setQuery(query);
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
  signedIn = ADA;
  signOut.mockClear();
  consoleError.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

test("the page says how many coins are left, and has no sprites, which are on the home page", async () => {
  await draw("ada", true);
  const html = await page();
  expect(html).toContain("9 coins");
  expect(html).not.toContain("/sprite");
});

test("the confirmation says what is lost", () => {
  expect(warning(ADA.email, 7)).toBe("Delete ada@example.com for good? You lose 7 unused coins and the sprites in your account.");
  expect(warning(ADA.email, 1)).toContain("You lose 1 unused coin and the sprites in your account");
  expect(warning(ADA.email, 0)).toBe("Delete ada@example.com for good? You lose the sprites in your account.");
});

test("a guest is sent to sign in, and can't delete anything", async () => {
  signedIn = null;
  const before = await everything();
  expect(await goneTo(page())).toBe("redirect to /sign-in?next=/account");
  expect(await goneTo(deleteAccount(ADA.email, 10))).toBe("redirect to /sign-in?next=/account");
  expect(await everything()).toEqual(before);
});

test("deleting leaves nothing of the member but bare runs and a bare pack, and everybody else's as it was", async () => {
  await draw("bob", true);
  await draw();
  const others = await everything();
  const runs = [await draw("ada"), await draw("ada", true), await start("ada", true)];
  await endRun(await start("ada"), { problem: "refused", cost: 0 }, "unused");

  expect(await goneTo(deleteAccount(ADA.email, 8))).toBe("redirect to /account/deleted");

  const left = await everything();
  const [theirs, bare] = [left.sprite_runs.filter(({ visitor }) => visitor), left.sprite_runs.filter(({ visitor }) => !visitor)];
  expect({ ...left, sprite_runs: theirs, free_spend: [] }).toEqual({
    ...others,
    free_spend: [],
    ...Object.fromEntries(["members", "sessions", "accounts", "verifications"].map((table) => [table, others[table].filter((row) => !/ada/i.test(JSON.stringify(row)))])),
    credit_purchases: expect.arrayContaining([others.credit_purchases[1], { ...others.credit_purchases[0], member_id: null }]),
  });
  expect(bare).toHaveLength(4);
  for (const row of bare) expect(row).toMatchObject({ problem: "deleted", made_by: null, credit_from: null, sprite: null, scaled: null, fingerprint: null });
  expect(JSON.stringify(left)).not.toMatch(/\bada\b/i); // a random id can have these letters in it
  expect(signOut).toHaveBeenCalled();
  for (const run of runs) await expect(startRun(run, "another browser", randomUUID())).rejects.toThrow("the run could not start");
});

test("deleting takes the sprites with it that were made as a guest and taken over, finished or not, and leaves a guest's", async () => {
  const [finished, running, others] = [await draw(), await start(), await draw()];
  for (const run of [finished, running]) await claimSprites("ada", `browser of ${run}`);
  expect(await query("select id from sprite_runs where made_by = 'ada'", [])).toHaveLength(2);
  await goneTo(deleteAccount(ADA.email, 10));
  await endRun(running, PICTURE, "a fingerprint");
  const rows = await query("select id, visitor, made_by, sprite, scaled, fingerprint from sprite_runs where id = any($1)", [[finished, running]]);
  expect(rows).toHaveLength(2);
  for (const row of rows) expect(row).toMatchObject({ visitor: null, made_by: null, sprite: null, scaled: null, fingerprint: null });
  expect(await query("select id from sprite_runs where id = $1 and sprite is not null", [others])).toHaveLength(1);
});

test("deleting forgets the address on what they bought as a guest too, and leaves those credits in their browser", async () => {
  await db.query("insert into credit_purchases (checkout_session, browser, email, credits) values ('cs_test_guest', 'a browser', 'ada@example.com', 10), ('cs_test_other', 'a browser', 'bob@example.com', 10)");
  await goneTo(deleteAccount(ADA.email, 10));
  expect(await query("select browser, email from credit_purchases where browser is not null order by checkout_session", [])).toEqual([{ browser: "a browser", email: null }, { browser: "a browser", email: "bob@example.com" }]);
});

test("a drawing that ends after its account was deleted keeps its cost and no picture", async () => {
  const [made, failed] = [await start("ada"), await start("ada")];
  await deleteAccount(ADA.email, 10).catch(() => {});
  await endRun(made, PICTURE, "a fingerprint");
  await endRun(failed, { problem: "refused", cost: 0.01 }, "unused");
  const rows = await query("select problem, cost, visitor, sprite, scaled, fingerprint from sprite_runs where id = any($1) order by cost", [[made, failed]]);
  const bare = { problem: "deleted", visitor: null, sprite: null, scaled: null, fingerprint: null };
  expect(rows).toEqual([{ ...bare, cost: "0.01" }, { ...bare, cost: "0.07" }]);
  expect(await query("select usd::float from free_spend", [])).toEqual([{ usd: 0.08 }]);
});

test("nobody is deleted by a page that names another account than the one signed in now", async () => {
  signedIn = { id: "bob", email: "bob@example.com" };
  const before = await everything();
  expect(await goneTo(deleteAccount(ADA.email, 10))).toBe("redirect to /account");
  expect(await everything()).toEqual(before);
});

test("nothing is deleted when there are more credits than the confirmation named", async () => {
  const before = await everything();
  for (const named of [9, NaN, undefined as unknown as number]) expect(await deleteAccount(ADA.email, named)).toBe("You have more coins than this page showed. Check the number and try again.");
  expect(await everything()).toEqual(before);
});

test("when the database fails halfway nothing is deleted, and the log doesn't quote it", async () => {
  await draw("ada");
  const before = await everything();
  setQuery(async (text, values) => {
    if (text.startsWith("delete from members")) throw new Error(`lost while deleting ${ADA.email}`);
    return query(text, values);
  });
  expect(await deleteAccount(ADA.email, 10)).toBe("That didn't work. Try again.");
  expect(await everything()).toEqual(before);
  expect(consoleError.mock.calls).toEqual([["account not deleted: no answer from the database"]]);
  expect(signOut).not.toHaveBeenCalled();
});

test("the database refuses to delete a member whose sprites weren't emptied", async () => {
  await draw("ada");
  await expect(db.query("delete from members where id = 'ada'")).rejects.toThrow("sprite_runs_made_by_fkey");
});
