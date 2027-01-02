// One drawing from its start to its sprite or the reason there is none, in Postgres (sprite_runs in db/match.sql).
import { HELD, unspentCredits } from "./credits";
import { tell } from "./health";
import { deleteOldLimits, run as sql, type Statement } from "./match-store";
import { SafeError } from "./safe-error";
import { FREE_HASH_DAYS, FREE_SPRITES, type SpriteProblem, type SpriteRun } from "./sprite-api";
import { type Made, MOST_SPRITE_COST, mostFor } from "./sprite-generator";
import { type Size, spriteSize } from "./sprite-size";

/** Failed drawings that give an address its free sprite back, per day. Each one can cost money. */
const GIVE_BACKS = 5;
/** What the failed drawings of a holder of credits may cost in 24 hours before the next has to wait, in drawings at the most one of up to four people can cost. They get every credit back. */
const PAID_FAILURES = 10;

/** How often a start tries while others at the same moment are quicker. */
const TRIES = 10;

const RUNNING = "sprite is null and problem is null";
// The route's maxDuration is 5 minutes, so its server has stopped by then. Only then may the next drawing be paid for.
const DEAD = `${RUNNING} and started < now() - interval '6 minutes'`;
/** Whoever may delete a sprite: the browser that made it ($2), also after signing out there, and the member whose it is ($3), in any browser. */
const MINE = "(visitor = $2::text or made_by = $3::text)";
/** Whether a credit paid for the drawing. The pack stays on its row when the credit goes back. */
const PAID = "credit_from is not null as paid";
/** Null, so no end, for an account's sprite: that stays until its maker deletes it or the account. */
const KEPT = "case when sprite is null then interval '1 day' when made_by is null then interval '30 days' end";
const LIVE = `visitor is not null and coalesce(started >= now() - ${KEPT}, true)`;
/** The day a sprite goes, in words. Null for one that stays. */
const UNTIL = `to_char(started + ${KEPT}, 'FMMonth FMDD, YYYY') as until`;
// What stays is the id, so that nobody can use it again, and whose free sprite or credit it was: the address and the browser, or the pack.
const EMPTIED = "problem = 'gone', visitor = null, made_by = null, sprite = null, scaled = null, fingerprint = null";
// The free sprite or credit goes back with the failure, in one statement on the row that took it, so it can't go back twice. The photo's fingerprint goes too: it is kept only for a drawing that runs and beside a sprite.
const GIVEN_BACK = `select count(*) from sprite_runs o where o.free_for = r.free_for and o.free_slot is null and o.started > now() - interval '1 day'`;
const FREE_SLOT_AFTER_FAILURE = `free_slot = case when (${GIVEN_BACK}) < ${GIVE_BACKS} then null else free_slot end`;
// The browser always gets its own back: others at its address can have used up the five.
const GIVE_BACK = `${FREE_SLOT_AFTER_FAILURE}, free_browser = null, credit_slot = null, fingerprint = null`;

/** What a drawing can use up: the columns that hold it, and a query for one that $1 has left, in the browser $2. $1 is an address, or the holders of credits. No row when there is none. */
type Source = { columns: string; left: string };
const FREE: Source = {
  columns: "free_for, free_slot, free_browser",
  // The browser has one, however many its address has.
  left: `select $1::text, n, $2::text from generate_series(1, ${FREE_SPRITES}) n where not exists (select from sprite_runs where free_for = $1 and free_slot = n)
    and not exists (select from sprite_runs where free_browser = $2 and free_slot is not null) order by n limit 1`,
};
// From the oldest pack. Any of its credits, so that starts at the same moment seldom pick the same one and have to try again.
const credit = (): Source => ({
  columns: "credit_from, credit_slot",
  left: `select pack, n from (${unspentCredits()}) unspent order by bought, random() limit 1`,
});
const DAY = "(started at time zone 'utc')::date";
const TODAY = "(now() at time zone 'utc')::date";

/** A run's id is a random UUID that the browser made. */
export const isRunId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

/** The daily cap in dollars. A setting that isn't a number lets no free sprite through. */
function dailyCap(): number {
  const usd = Number(process.env.DAILY_BUDGET_USD || 2);
  return Number.isFinite(usd) ? usd : 0;
}

/**
 * What a run that can cost so much holds until it ends, in dollars. Nothing for the fake generator on a dev server: every
 * worktree's server counts in the one dev database, so browser checks in one would use up the cap of the others.
 */
const heldFor = (most: number) => (process.env.NODE_ENV === "development" && process.env.SPRITE_FAKE ? 0 : most);

/**
 * Ends drawings whose server died, empties the runs that are past their time and forgets old addresses, those in the
 * limits table and of guests' used packs too. Returns how many runs it emptied. The daily job calls it, and every start, in case the job fails unseen.
 */
export async function deleteExpired(): Promise<number> {
  // What such a drawing cost is unknown, so its reservation stays counted.
  const dead = await sql(`update sprite_runs r set problem = 'failed', ${GIVE_BACK} where ${DEAD} returning ${PAID}`, []);
  for (const { paid } of dead) tell({ event: "drawing failed", at: "never ended", paid: paid === true });
  await deleteOldLimits();
  // The hashes have to go within 90 days, so this leaves room for a job that runs late or fails a few times.
  await sql(`update sprite_runs set free_for = null, free_slot = null, free_browser = null where free_for is not null and started < now() - interval '${FREE_HASH_DAYS} days'`, []);
  // Once every credit of a guest's pack made a sprite none can come back, so there is nothing to claim with the address.
  await sql(`update credit_purchases p set email = null where email is not null and credits <= (select count(*) from sprite_runs where credit_from = p.checkout_session and credit_slot is not null and not (${RUNNING}))`, []);
  return (await sql(`update sprite_runs set ${EMPTIED} where visitor is not null and not (${LIVE}) returning id`, [])).length;
}

/**
 * Null when the run is new and the caller has to draw it. Else what to show instead: the same run, the sprite saved
 * for this fingerprint, the run this visitor already has going for it, or why there can't be a new one. A new run uses a free
 * sprite of the address `freeFor` and of the visitor's browser, and when it can't have one, a credit of the holders `payers`: a member, a guest's key, both or nobody. Either way it is that
 * member's sprite. `most` is the most this drawing can cost, in dollars. `again` draws even if there is a saved sprite.
 */
export async function startRun(id: string, visitor: string, freeFor: string, fingerprint?: string, member?: string, payers: string[] = [], most = MOST_SPRITE_COST, again = false): Promise<SpriteRun | "free-used" | "too-many" | "too-many-failed" | null> {
  const held = heldFor(most);
  const saved = async () => (again ? undefined : await savedSprite(fingerprint));
  await deleteExpired();
  const repeat = await saved();
  if (repeat) return repeat;

  /** `reserved` says whether the new run may cost what it can. */
  async function start({ columns, left }: Source, whose: string | string[], reserved: () => Promise<boolean>): Promise<SpriteRun | "none-left" | "too-many" | null> {
    // Another start can take the same slot, and the running drawing can end between the statements. Then this one may start after all.
    for (let tries = 0; tries < TRIES; tries++) {
      // One statement takes the free sprite or credit and starts the run. The table takes one running drawing per visitor and photo and one run per slot, so starts at the same moment can't both get here (ADR 0003).
      // The lock on the member makes it wait for an account that is being deleted, and then it can't start (lib/account.ts).
      const [started] = await sql(
        `insert into sprite_runs (id, visitor, made_by, fingerprint, ${columns}) select $3::uuid, $2::text, $4::text, $5::text, left_over.* from (${left}) left_over
         where $4::text is null or exists (select from members where id = $4 for key share) on conflict do nothing returning id`,
        [whose, visitor, id, member ?? null, fingerprint ?? null],
      );
      let drawing = false;
      try {
        // The same photo's drawing can have ended since the look above. From here on this visitor has no other of it running.
        const late = await saved();
        if (started) {
          drawing = !late && (await reserved());
          return late ?? (drawing ? null : "too-many");
        }
        const found = late ?? (await going(id, visitor, fingerprint));
        if (found) return found;
      } finally {
        if (started && !drawing) await dropRun(id);
      }
      if (!(await sql(`select $2::text from (${left}) left_over`, [whose, visitor])).length) return "none-left";
    }
    throw new SafeError("the run could not start"); // the id was used before, by another visitor or for a sprite that is gone
  }

  const free = await start(FREE, freeFor, () => reserve(id, held));
  if (free === null || typeof free === "object") return free;
  if (payers.length) {
    const paid = await start(credit(), payers, () => mayFail(payers)); // paid for already, so the daily cap doesn't count it
    if (paid === "too-many") return "too-many-failed";
    if (paid !== "none-left") return paid;
  }
  return free === "none-left" ? "free-used" : free;
}

/**
 * What a start would answer now without drawing, or null when it would draw. The photo's check costs money and comes
 * before the start, so it is only made on a null. The start itself still decides. It takes what the start takes, all of it needed or not. Nobody has counted the people yet, so it goes by the cost of up to four.
 */
export async function beforeStart(id: string, visitor: string, freeFor: string, fingerprint?: string, member?: string, payers: string[] = [], again = false): Promise<SpriteRun | "free-used" | "too-many" | null> {
  await deleteExpired(); // gives back what a drawing whose server died still holds
  const found = (!again && (await savedSprite(fingerprint))) || (await going(id, visitor, fingerprint));
  if (found) return found;
  if (await hasFreeSprite(freeFor, visitor)) return null;
  const left = async ({ left }: Source, whose: string | string[]) => (await sql(`select $2::text from (${left}) left_over`, [whose, visitor])).length > 0;
  if (payers.length && (await left(credit(), payers))) return null;
  return (await left(FREE, freeFor)) ? "too-many" : "free-used";
}

/** Whether a start would be free now, for what the page says of it. The start itself decides. Without a visitor, on a first visit, the address alone counts. `most` is the most the drawing can cost: that of up to four people, unless said. */
export async function hasFreeSprite(freeFor: string, visitor?: string, most = MOST_SPRITE_COST): Promise<boolean> {
  const [{ free }] = await sql(
    `select exists (${FREE.left}) and case when $3::numeric = 0 then $4::numeric > 0
       else coalesce((select usd from free_spend where day = ${TODAY}), 0) + $3::numeric <= $4::numeric end as free`,
    [freeFor, visitor ?? null, heldFor(most), dailyCap()],
  );
  return free === true;
}

/** Whether this browser has had its own free sprite, whatever its address and the day's cap say. */
export const usedFreeSprite = async (visitor: string) => (await sql("select from sprite_runs where free_browser = $1 and free_slot is not null", [visitor])).length > 0;

/** Holds the most this run can cost of its day's cap. False when that doesn't fit. One statement, so starts at the same moment can't share the last of it. */
async function reserve(id: string, held: number): Promise<boolean> {
  if (!held) return dailyCap() > 0; // a cap of 0 still stops it, to see what the page says then
  const rows = await sql(
    `insert into free_spend as f (day, usd) select ${DAY}, $2::numeric from sprite_runs where id = $1 and $2::numeric <= $3::numeric
     on conflict (day) do update set usd = f.usd + excluded.usd where f.usd + excluded.usd <= $3::numeric
     returning day`,
    [id, held, dailyCap()],
  );
  return rows.length > 0;
}

/** Whether these holders' failed drawings of the last 24 hours stay within the limit even if all that run now fail at the most they can cost. Asked once the new run is saved, so that starts at the same moment count each other. */
async function mayFail(holders: string[]): Promise<boolean> {
  // A run without a cost is still running, or its server died. No row says how many people it draws, so it counts as the dearest.
  const [{ fits }] = await sql(
    `select sum(coalesce(cost, $3::numeric)) <= ${PAID_FAILURES} * $2::numeric as fits from sprite_runs join credit_purchases p on checkout_session = credit_from
     where ${HELD} and (credit_slot is null or ${RUNNING}) and started > now() - interval '1 day'`,
    [holders, MOST_SPRITE_COST, mostFor("more")],
  );
  return fits === true;
}

/** The newest sprite of this photo. */
const savedSprite = async (fingerprint?: string) => (fingerprint ? await first("fingerprint = $1 and sprite is not null order by started desc", [fingerprint]) : undefined);

/** This visitor's run with that id, or else the one that runs for this photo. */
const going = (id: string, visitor: string, fingerprint?: string) =>
  first(`visitor = $2 and (id = $1 or (${RUNNING} and fingerprint is not distinct from $3::text)) order by id = $1 desc`, [id, visitor, fingerprint ?? null]);

/** Whoever knows a run's id may see it: the id can't be guessed. */
export const findRun = (id: string) => first("id = $1", [id]);

/** What a sprite's page shows, which has no `sprite` yet while that is drawn. It is mine when this visitor may delete it, and it goes on the day `until`, if it goes. */
export async function findSprite(id: string, visitor = "", member?: string): Promise<{ sprite?: string; mine: boolean; until?: string } | undefined> {
  const [row] = await sql(
    `select encode(sprite, 'base64') as sprite, ${MINE} as mine, ${UNTIL}
     from sprite_runs where id = $1 and problem is null and not (${DEAD}) and ${LIVE}`,
    [id, visitor, member ?? null],
  );
  return row && { ...(row.sprite !== null && { sprite: dataUrl(row.sprite) }), mine: row.mine === true, until: day(row.until) };
}

/** Its fingerprint goes with it. Only a finished one: deleting a running run would make room for a second paid drawing of its photo. */
export const deleteOwnSprite = (id: string, visitor = "", member?: string) =>
  sql(`update sprite_runs set ${EMPTIED} where id = $1 and ${MINE} and sprite is not null`, [id, visitor, member ?? null]);

/** Gives a member who signs in the sprites that this browser made as a guest and that are still there, and what it is making. Another member's are never a guest's. */
export const claimSprites = (member: string, visitor: string) =>
  sql(
    `with m as (select id from members where id = $1 for key share) -- waits for an account that is being deleted, and then finds none
     update sprite_runs set made_by = m.id from m where made_by is null and visitor = $2 and problem is null and ${LIVE}`,
    [member, visitor],
  );

/** One of a visitor's sprites, without its picture. It has no `size` while it is being made. */
export type OwnSprite = { run: string; size?: Size; /** How many minutes ago it was started. */ minutes: number };

/**
 * What somebody has made and what is being made for them, the newest first: a member's in any browser, and what this browser
 * made without an account. What another member made in this browser isn't theirs, and isn't a guest's either.
 */
export async function ownSprites(visitor?: string, member?: string): Promise<OwnSprite[]> {
  const rows = await sql(
    // A PNG says its size in its first 24 bytes.
    `select id, encode(substring(sprite from 1 for 24), 'base64') as start, extract(epoch from now() - started) / 60 as minutes from sprite_runs
     where ${LIVE} and problem is null and not (${DEAD}) and (made_by = $2::text or (made_by is null and visitor = $1::text)) order by started desc, id`,
    [visitor ?? null, member ?? null],
  );
  return rows.map(({ id, start, minutes }) => ({ run: String(id), ...(start !== null && { size: spriteSize(dataUrl(start)) }), minutes: Number(minutes) }));
}

/** The picture alone, for whoever knows its run's id. */
export async function spritePicture(id: string): Promise<Buffer | undefined> {
  const [row] = await sql(`select encode(sprite, 'base64') as sprite from sprite_runs where id = $1 and sprite is not null and ${LIVE}`, [id]);
  return row && Buffer.from(String(row.sprite), "base64");
}

/** Empties every run of a member, a running one too: endRun then drops its picture. */
export const emptyRunsOf = (member: string): Statement => [`update sprite_runs set ${EMPTIED} where made_by = $1`, [member]];

/** Forgets a run that was started but never drawn, and so gives its free sprite or credit back. */
const dropRun = (id: string) => sql("delete from sprite_runs where id = $1", [id]);

/**
 * Ends the run and settles a free one's reservation to the real cost, in one statement, so a second call changes nothing.
 * A run without a visitor was emptied while it was
 * drawn, because its account was deleted. It keeps the cost and nothing else. `most` is what its start was given. Says whether a
 * credit paid for it, or undefined when it had ended before.
 */
export async function endRun(id: string, made: Made, fingerprint: string, most = MOST_SPRITE_COST): Promise<boolean | undefined> {
  const [end, values] =
    "problem" in made
      ? [`problem = coalesce(problem, $4), ${GIVE_BACK}`, [made.problem]]
      : [
          `problem = case when visitor is null then 'gone' end,
           (sprite, scaled, fingerprint) = (select decode($4, 'base64'), decode($5, 'base64'), $6::text where visitor is not null)`,
          [made.sprite.toString("base64"), made.scaled.toString("base64"), fingerprint],
        ];
  const [ended] = await sql(
    `with ended as (update sprite_runs r set cost = $2::numeric, ${end} where id = $1 and cost is null returning started, free_for, ${PAID}),
       settled as (update free_spend set usd = usd + $2::numeric - $3::numeric from ended where free_for is not null and day = ${DAY})
     select paid from ended`,
    [id, made.cost, heldFor(most), ...values],
  );
  return ended && ended.paid === true;
}

async function first(where: string, values: unknown[]): Promise<SpriteRun | undefined> {
  const [row] = await sql(
    `select id, encode(sprite, 'base64') as sprite, encode(scaled, 'base64') as scaled,
       case when ${DEAD} then 'failed' else problem end as problem, ${UNTIL}
     from sprite_runs where ${LIVE} and ${where} limit 1`,
    values,
  );
  if (!row) return undefined;
  const run = String(row.id);
  if (row.sprite) return { run, state: "done", sprite: dataUrl(row.sprite), scaled: dataUrl(row.scaled), until: day(row.until) };
  return row.problem ? { run, state: "failed", error: row.problem as SpriteProblem } : { run, state: "running" };
}

const day = (until: unknown) => (until === null ? undefined : String(until));

// Postgres breaks base64 into lines.
const dataUrl = (png: unknown) => `data:image/png;base64,${String(png).replaceAll("\n", "")}`;
