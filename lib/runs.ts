// One drawing from its start to its sprite or the reason there is none, in Postgres (sprite_runs in db/match.sql).
import { run as sql } from "./match-store";
import { SafeError } from "./safe-error";
import type { SpriteProblem, SpriteRun } from "./sprite-api";
import type { Made } from "./sprite-generator";

const RUNNING = "sprite is null and problem is null";
// The route's maxDuration is 5 minutes, so its server has stopped by then. Only then may the next drawing be paid for.
const DEAD = `${RUNNING} and started < now() - interval '6 minutes'`;
const KEPT = "case when sprite is null then interval '1 day' else interval '30 days' end";
const EXPIRED = `started < now() - ${KEPT}`;

/** A run's id is a random UUID that the browser made. */
export const isRunId = (id: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

/** How many rows went. The daily job calls it, and every start, in case the job fails unseen. */
export const deleteExpired = async () => (await sql(`delete from sprite_runs where ${EXPIRED} returning id`, [])).length;

/**
 * Null when the run is new and the caller has to draw it. Else what to show instead: the same run, the sprite saved
 * for this fingerprint, or the run this visitor already has going. Without a fingerprint no saved sprite counts.
 */
export async function startRun(id: string, visitor: string, fingerprint?: string): Promise<SpriteRun | null> {
  const saved = async () => (fingerprint ? await first("fingerprint = $1 order by started desc", [fingerprint]) : undefined);
  await deleteExpired();
  await sql(`update sprite_runs set problem = 'failed' where visitor = $1 and ${DEAD}`, [visitor]);
  const repeat = await saved();
  if (repeat) return repeat;
  // The running drawing can end between the two statements, and then this one may start after all.
  for (let tries = 0; tries < 3; tries++) {
    // One statement, and the table takes one running drawing per visitor, so starts at the same moment can't both get here (ADR 0003).
    const started = await sql("insert into sprite_runs (id, visitor) values ($1, $2) on conflict do nothing returning id", [id, visitor]);
    if (started.length) {
      // The same photo's drawing can have ended since the look above. From here on this visitor has no other running.
      const late = await saved();
      if (late) await dropRun(id);
      return late ?? null;
    }
    const found = await first(`visitor = $2 and (id = $1 or ${RUNNING}) order by id = $1 desc`, [id, visitor]);
    if (found) return found;
  }
  throw new SafeError("the run could not start"); // another visitor's run has this id
}

/** Whoever knows a run's id may see it: the id can't be guessed. */
export const findRun = (id: string) => first("id = $1", [id]);

/** What a visitor who comes back sees: their last run, whether it runs, is done or failed. */
export const newestRun = (visitor: string) => first("visitor = $1 order by started desc", [visitor]);

/** What a finished sprite's page shows. It is mine when this visitor made it, and it goes on the day `until`. */
export async function findSprite(id: string, visitor = ""): Promise<{ sprite: string; scaled: string; mine: boolean; until: string } | undefined> {
  const [row] = await sql(
    `select encode(sprite, 'base64') as sprite, encode(scaled, 'base64') as scaled, visitor = $2 as mine, to_char(started + ${KEPT}, 'FMMonth FMDD, YYYY') as until
     from sprite_runs where id = $1 and sprite is not null and not (${EXPIRED})`,
    [id, visitor],
  );
  return row && { sprite: dataUrl(row.sprite), scaled: dataUrl(row.scaled), mine: row.mine === true, until: String(row.until) };
}

/** Its fingerprint goes with it. Only a finished one: deleting a running run would make room for a second paid drawing. */
export const deleteOwnSprite = (id: string, visitor: string) =>
  sql("delete from sprite_runs where id = $1 and visitor = $2 and sprite is not null", [id, visitor]);

/** Forgets a run that was started but never drawn. */
export const dropRun = (id: string) => sql("delete from sprite_runs where id = $1", [id]);

/** The fingerprint is kept only beside a sprite, so it always goes with it. */
export async function endRun(id: string, made: Made, fingerprint: string): Promise<void> {
  if ("problem" in made) {
    await sql("update sprite_runs set problem = $2, cost = $3 where id = $1", [id, made.problem, made.cost]);
    return;
  }
  await sql(
    "update sprite_runs set problem = null, sprite = decode($2, 'base64'), scaled = decode($3, 'base64'), fingerprint = $4, cost = $5 where id = $1",
    [id, made.sprite.toString("base64"), made.scaled.toString("base64"), fingerprint, made.cost],
  );
}

async function first(where: string, values: unknown[]): Promise<SpriteRun | undefined> {
  const [row] = await sql(
    `select id, encode(sprite, 'base64') as sprite, encode(scaled, 'base64') as scaled,
       case when ${DEAD} then 'failed' else problem end as problem
     from sprite_runs where not (${EXPIRED}) and ${where} limit 1`,
    values,
  );
  if (!row) return undefined;
  const run = String(row.id);
  if (row.sprite) return { run, state: "done", sprite: dataUrl(row.sprite), scaled: dataUrl(row.scaled) };
  return row.problem ? { run, state: "failed", error: row.problem as SpriteProblem } : { run, state: "running" };
}

// Postgres breaks base64 into lines.
const dataUrl = (png: unknown) => `data:image/png;base64,${String(png).replaceAll("\n", "")}`;
