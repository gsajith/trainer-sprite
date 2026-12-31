// What has to hold when 20 requests reach the database at the same moment (ADR 0003): `npm run at-once`.
// It needs .env.local with the dev database's address, works in a schema of its own there and removes it again.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { eraseMember } from "@/lib/account";
import { photoVerdict } from "@/lib/checked";
import { addPack, claimPacks, creditBalance } from "@/lib/credits";
import { run } from "@/lib/match-store";
import { endRun, startRun } from "@/lib/runs";
import { MOST_SPRITE_COST } from "@/lib/sprite-generator";
import { CONNECTIONS, scratch } from "./at-once";

const ROUNDS = 5; // one round can pass by luck
let db: Awaited<ReturnType<typeof scratch>>;

beforeAll(async () => {
  db = await scratch();
});
afterAll(async () => {
  const { schema, left } = await db.drop();
  expect(left).not.toContain(schema);
  if (left.length) console.log(`Schemas of other or stopped runs: ${left.join(", ")}`);
});
beforeEach(async () => {
  process.env.DAILY_BUDGET_USD = "1000";
  process.env.STRIPE_SECRET_KEY = "sk_test_unused"; // packs of test cards count only beside a test key
  await db.sql("truncate sprite_runs, free_spend, members cascade");
});

/** Starts a run on every connection and counts those that may draw. */
const started = async (visitor: (n: number) => string, address: (n: number) => string, member?: string) =>
  (await db.atOnce((n) => startRun(randomUUID(), visitor(n), address(n), undefined, member, member ? [member] : []))).filter((instead) => instead === null).length;

/** What each round gave. */
async function rounds(play: (round: number) => Promise<number>) {
  const found: number[] = [];
  for (let round = 0; round < ROUNDS; round++) found.push(await play(round));
  return found;
}
const all = (count: number) => Array(ROUNDS).fill(count);

test("20 browsers at one address get one free sprite", async () => {
  expect(await rounds((round) => started((n) => `browser ${round}.${n}`, () => `address ${round}`))).toEqual(all(1));
});

test("the same photo sent 20 times from one browser gets one drawing and takes one of its ten credits", async () => {
  await db.sql(`insert into members (id, name, email, "emailVerified", "updatedAt") values ('ada', '', 'ada@example.com', true, now())`);
  await addPack({ id: "cs_test_ten", payment_status: "paid", client_reference_id: "ada", metadata: { site: "trainer-sprite", credits: "10" } } as unknown as Parameters<typeof addPack>[0]);
  await startRun(randomUUID(), "first", "address"); // the free sprite
  const found = await rounds(async (round) => {
    const answers = await db.atOnce(() => startRun(randomUUID(), "browser", "address", `photo ${round}`, "ada", ["ada"]));
    const [{ run }] = (await db.sql(`select id as run from sprite_runs where fingerprint = 'photo ${round}'`)) as { run: string }[];
    expect(answers.filter((instead) => instead !== null)).toEqual(Array(CONNECTIONS - 1).fill({ run, state: "running" }));
    expect(await creditBalance("ada")).toBe(9 - round);
    return answers.filter((instead) => instead === null).length;
  });
  expect(found).toEqual(all(1));
});

test("20 photos from one browser with ten credits get ten drawings", async () => {
  process.env.GROUP_SPRITES = "";
  await db.sql(`insert into members (id, name, email, "emailVerified", "updatedAt") values ('ada', '', 'ada@example.com', true, now())`);
  await addPack({ id: "cs_test_ten", payment_status: "paid", client_reference_id: "ada", metadata: { site: "trainer-sprite", credits: "10" } } as unknown as Parameters<typeof addPack>[0]);
  const found = await rounds(async () => {
    await db.sql("truncate sprite_runs");
    await startRun(randomUUID(), "first", "address"); // the free sprite
    const answers = await db.atOnce((n) => startRun(randomUUID(), "browser", "address", `photo ${n}`, "ada", ["ada"]));
    return answers.filter((instead) => instead === null).length;
  });
  expect(found).toEqual(all(10));
});

test("a daily cap with room for three lets three start", async () => {
  process.env.DAILY_BUDGET_USD = String(3.5 * MOST_SPRITE_COST);
  const found = await rounds(async (round) => {
    await db.sql("truncate free_spend");
    return started((n) => `browser ${round}.${n}`, (n) => `address ${round}.${n}`);
  });
  expect(found).toEqual(all(3));
});

test("a run that ends 20 times settles its cost once", async () => {
  const found = await rounds(async (round) => {
    await db.sql("truncate free_spend");
    const run = randomUUID();
    await startRun(run, `browser ${round}`, `address ${round}`);
    await db.atOnce(() => endRun(run, { problem: "failed", cost: 0.01 }, ""));
    return Number((await db.sql("select usd from free_spend"))[0].usd);
  });
  expect(found).toEqual(all(0.01));
});

test("a payment reported 20 times adds its credits once", async () => {
  await db.sql(`insert into members (id, name, email, "emailVerified", "updatedAt") values ('ada', '', 'ada@example.com', true, now())`);
  const found = await rounds(async (round) => {
    const paid = { id: `cs_test_${round}`, payment_status: "paid", client_reference_id: "ada", metadata: { site: "trainer-sprite", credits: "10" } };
    await db.atOnce(() => addPack(paid as unknown as Parameters<typeof addPack>[0]));
    return creditBalance("ada");
  });
  expect(found).toEqual([10, 20, 30, 40, 50]);
});

test("20 browsers of a member with ten credits get ten drawings", async () => {
  await db.sql(`insert into members (id, name, email, "emailVerified", "updatedAt") values ('ada', '', 'ada@example.com', true, now())`);
  await addPack({ id: "cs_test_ten", payment_status: "paid", client_reference_id: "ada", metadata: { site: "trainer-sprite", credits: "10" } } as unknown as Parameters<typeof addPack>[0]);
  const found = await rounds(async (round) => {
    await db.sql("truncate sprite_runs");
    await startRun(randomUUID(), "first", "address"); // the free sprite
    return started((n) => `browser ${round}.${n}`, () => "address", "ada");
  });
  expect(found).toEqual(all(10));
  expect(await creditBalance("ada")).toBe(0);
});

test("a guest's pack gives ten drawings while two browsers, its account and the sign-ins that move it come at the same moment", async () => {
  await db.sql(`insert into members (id, name, email, "emailVerified", "updatedAt") values ('ada', '', 'ada@example.com', true, now())`);
  const found = await rounds(async (round) => {
    await db.sql("truncate sprite_runs, credit_purchases");
    await startRun(randomUUID(), "first", "address"); // the free sprite
    const paid = { id: `cs_test_${round}`, payment_status: "paid", customer_details: { email: "ada@example.com" }, metadata: { site: "trainer-sprite", credits: "10", browser: `guest ${round}` } };
    await addPack(paid as unknown as Parameters<typeof addPack>[0]);
    // Of 20 connections one or two sign in, one reports the payment again, and the rest start a drawing: every other one with the browser alone.
    const starts = await db.atOnce(async (n) => {
      if (n % 9 === 0) return void (await claimPacks("ada"));
      if (n === 1) return void (await addPack(paid as unknown as Parameters<typeof addPack>[0]));
      return startRun(randomUUID(), `browser ${round}.${n}`, "address", undefined, undefined, [n % 2 ? `guest ${round}` : "ada"]);
    });
    // Some came before the pack had moved, or found it gone, so what is left is started now.
    const more = await started((n) => `browser ${round}.later.${n}`, () => "address", "ada");
    expect([await creditBalance("ada"), await creditBalance(`guest ${round}`)]).toEqual([0, 0]);
    return starts.filter((instead) => instead === null).length + more;
  });
  expect(found).toEqual(all(10));
});

test("a guest's payment reported over and over while its account is deleted leaves no credits behind", async () => {
  const found = await rounds(async (round) => {
    await db.sql(`insert into members (id, name, email, "emailVerified", "updatedAt") values ('ada', '', 'ada@example.com', true, now())`);
    const paid = { id: `cs_test_${round}`, payment_status: "paid", customer_details: { email: "ada@example.com" }, metadata: { site: "trainer-sprite", credits: "10", browser: "guest" } };
    const pay = () => addPack(paid as unknown as Parameters<typeof addPack>[0]);
    await pay();
    await claimPacks("ada");
    let deleted = false;
    await db.atOnce(async (n) => {
      if (n === 0) return eraseMember({ id: "ada", email: "ada@example.com" }).finally(() => (deleted = true));
      do await pay();
      while (!deleted);
    });
    return (await creditBalance("ada")) + (await creditBalance("guest"));
  });
  expect(found).toEqual(all(0));
});

test("payments, paid starts and a drawing that ends wait for an account that is being deleted, and none is left over or fails on it", async () => {
  await db.sql(`insert into members (id, name, email, "emailVerified", "updatedAt") values ('ada', '', 'ada@example.com', true, now())`);
  const pay = (id: string) => addPack({ id, payment_status: "paid", client_reference_id: "ada", metadata: { site: "trainer-sprite", credits: "10" } } as unknown as Parameters<typeof addPack>[0]);
  await pay("cs_test_before");
  const drawing = randomUUID();
  await startRun(drawing, "first", "address", undefined, "ada"); // the free sprite
  const held = Promise.withResolvers<void>();
  const halfway = Promise.withResolvers<void>();
  /** Waits until so many connections wait for another one's lock. */
  const waiting = async (count: number) => {
    const blocked = "select count(*)::int as n from pg_stat_activity where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0";
    for (let looks = 0; looks < 200 && Number((await run(blocked, []))[0].n) < count; looks++) await sleep(50);
  };
  const ended = await db.atOnce(async (n) => {
    if (n === 0) {
      // Holds a run of theirs, so that the deletion stops halfway until the others have come.
      await run("begin", []);
      await run("select from sprite_runs where made_by = 'ada' for update", []);
      held.resolve();
      await waiting(1);
      halfway.resolve();
      await waiting(CONNECTIONS - 1);
      return run("commit", []).then(() => "let go");
    }
    await (n === 1 ? held : halfway).promise;
    if (n === 1) return eraseMember({ id: "ada", email: "ada@example.com" }).then(() => "deleted");
    if (n === 2) return endRun(drawing, { sprite: Buffer.from("small"), scaled: Buffer.from("big"), cost: 0.07 }, "a fingerprint").then(() => "drawn");
    return n % 2 ? pay(`cs_test_${n}`).then(() => "paid") : startRun(randomUUID(), `browser ${n}`, "address", undefined, "ada", ["ada"]);
  });
  expect(ended).toEqual(Array.from({ length: CONNECTIONS }, (_, n) => ["let go", "deleted", "drawn"][n] ?? (n % 2 ? "paid" : "free-used")));
  expect(await db.sql("select (select count(*)::int from members) as members, (select count(*)::int from credit_purchases where member_id is not null) as packs, count(*)::int as runs, count(visitor)::int + count(sprite)::int + count(fingerprint)::int as kept, min(cost)::float as cost from sprite_runs")).toEqual([{ members: 0, packs: 0, runs: 1, kept: 0, cost: 0.07 }]);
});

test("20 photos of one browser get its ten checks", async () => {
  Object.assign(process.env, { PHOTO_FINGERPRINT_SECRET: "a value for tests, longer than 32 characters", SPRITE_FAKE: "1" });
  const found = await rounds(async (round) => {
    const answers = await db.atOnce((n) => photoVerdict(Buffer.from("unused"), `print ${n}`, null, { browser: `browser ${round}`, address: `address ${round}`, holders: [] }));
    return answers.filter((answer) => "verdict" in answer).length;
  });
  expect(found).toEqual(all(10));
});

// The proof that the checks above can fail: with one connection, or statements that wait for each other, this one would too.
test(`without its index, some of the ${CONNECTIONS} browsers at one address get through together`, async () => {
  await db.sql("drop index sprite_runs_free");
  const found = await rounds((round) => started((n) => `browser ${round}.${n}`, () => `address ${round}`));
  expect(Math.max(...found)).toBeGreaterThan(1);
});

test("one browser with 20 addresses gets one free sprite, and more without that index", async () => {
  const play = (name: string) =>
    rounds(async (round) => (await db.atOnce((n) => startRun(randomUUID(), `${name} ${round}`, `${name} ${round}.${n}`, `photo ${n}`))).filter((instead) => instead === null).length);
  expect(await play("browser")).toEqual(all(1));
  await db.sql("drop index sprite_runs_free_browser");
  expect(Math.max(...(await play("other browser")))).toBeGreaterThan(1);
});

test("without its index, the same photo sent 20 times is drawn more than once", async () => {
  await db.sql("drop index sprite_runs_one_per_photo");
  const found = await rounds(async (round) => (await db.atOnce((n) => startRun(randomUUID(), `browser ${round}`, `address ${round}.${n}`, "photo"))).filter((instead) => instead === null).length);
  expect(Math.max(...found)).toBeGreaterThan(1);
});
