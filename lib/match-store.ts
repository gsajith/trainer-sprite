// The database connection, and the reference sprites and usage counts in it (db/match.sql).
import { neon } from "@neondatabase/serverless";
import { SafeError } from "./safe-error";

/** Runs one statement and returns its rows. */
export type Query = (text: string, values: unknown[]) => Promise<Record<string, unknown>[]>;

/** A statement and its values. */
export type Statement = [text: string, values: unknown[]];
type Together = (statements: Statement[]) => Promise<unknown>;

export type Limit = { name: string; most: number; hours: number };

let database: { query: Query; together: Together } | undefined;

// Tests put an in-process database here. It has one connection, so a transaction can go through it statement by statement.
export function setQuery(query: Query) {
  const together: Together = async (statements) => {
    await query("begin", []);
    try {
      for (const statement of statements) await query(...statement);
      await query("commit", []);
    } catch (error) {
      await query("rollback", []);
      throw error;
    }
  };
  database = { query, together };
  enlarged = undefined;
  sheet = undefined;
}

function connected() {
  return (database ??= (() => {
    const sql = neon(process.env.DATABASE_URL!);
    return { query: (text, values) => sql.query(text, values), together: (statements) => sql.transaction(statements.map(([text, values]) => sql.query(text, values))) };
  })());
}

/** Runs one statement in the database. */
export const run: Query = (text, values) => connected().query(text, values);

/** Runs statements in one transaction, so either all of them count or none. Each one sees what others saved before it began. */
export const runTogether: Together = (statements) => connected().together(statements);

/** Uses one of a limit. False, and nothing used, when none are left in the window. */
export async function take({ name, most, hours }: Limit, who = "everyone"): Promise<boolean> {
  // One statement, so requests at the same moment can't share the last one (ADR 0003).
  const rows = await run(
    `insert into match_limits as l (key, since, used) values ($1, now(), 1)
     on conflict (key) do update set
       since = case when l.since < now() - make_interval(hours => $3) then now() else l.since end,
       used = case when l.since < now() - make_interval(hours => $3) then 1 else l.used + 1 end
     where l.used < $2 or l.since < now() - make_interval(hours => $3)
     returning used`,
    [`${name}:${who}`, most, hours],
  );
  await deleteOldLimits();
  return rows.length > 0;
}

/** Seconds until a used-up limit opens again. */
export async function waitFor({ name, hours }: Limit, who = "everyone"): Promise<number> {
  const [row] = await run("select ceil(extract(epoch from since + make_interval(hours => $2) - now()))::int as wait from match_limits where key = $1", [`${name}:${who}`, hours]);
  return Math.max(1, Number(row?.wait ?? 1));
}

/** No window is longer than a day, so an older row counts for nothing and its hash needn't be kept. */
export const deleteOldLimits = () => run("delete from match_limits where since < now() - interval '1 day'", []);

/** Undoes one take, for when what it was taken for failed. */
export async function giveBack({ name }: Limit, who = "everyone"): Promise<void> {
  await run("update match_limits set used = used - 1 where key = $1 and used > 0", [`${name}:${who}`]);
}

let enlarged: Promise<Map<string, string>> | undefined;

/** Every kept sprite as Jev sees it, by id. Read once per server, so a new load shows once it restarts. */
export function enlargedSprites(): Promise<Map<string, string>> {
  enlarged ??= run("select id, encode(enlarged, 'base64') as png from reference_sprites where kept", []).then(byId);
  // An error, or a database not loaded yet, mustn't stick.
  enlarged.then(({ size }) => size || (enlarged = undefined)).catch(() => (enlarged = undefined));
  return enlarged;
}

/** The sprites to show, as base64 PNGs, by id. */
export async function shownSprites(ids: string[]): Promise<Map<string, string>> {
  const rows = await run("select id, encode(png, 'base64') as png from reference_sprites where id = any($1)", [ids]);
  return byId(rows);
}

const drawingPicture = async (name: string) => byId(await run("select name as id, encode(png, 'base64') as png from drawing_pictures where name = $1", [name])).get(name);

let sheet: Promise<string | undefined> | undefined;

/** The example sheet, by far the largest row. Read once per server like the sprites above, so a new load shows once it restarts. */
function exampleSheet(): Promise<string | undefined> {
  sheet ??= drawingPicture("sheet");
  // As above, an error or a missing sheet mustn't stick.
  sheet.then((png) => png || (sheet = undefined)).catch(() => (sheet = undefined));
  return sheet;
}

/** What a drawing needs beside the photo: the example sheet and one grey mannequin, as base64 PNGs. */
export async function drawingPictures(mannequin: string): Promise<{ sheet: string; mannequin: string }> {
  const [examples, grey] = await Promise.all([exampleSheet(), drawingPicture(mannequin)]);
  if (!examples || !grey) throw new SafeError(`the database lacks ${examples ? `mannequin ${mannequin}` : "the example sheet"}`);
  return { sheet: examples, mannequin: grey };
}

// Postgres breaks base64 into lines.
const byId = (rows: Record<string, unknown>[]) =>
  new Map(rows.map(({ id, png }) => [String(id), String(png).replaceAll("\n", "")]));
