// The reference sprites and the usage counts, in Postgres (db/match.sql).
import { neon } from "@neondatabase/serverless";

/** Runs one statement and returns its rows. */
export type Query = (text: string, values: unknown[]) => Promise<Record<string, unknown>[]>;

export type Limit = { name: string; most: number; hours: number };

// Tests put an in-process database here.
let query: Query | undefined;
export const setQuery = (q: Query) => void (query = q);

function run(text: string, values: unknown[]) {
  query ??= (() => {
    const sql = neon(process.env.DATABASE_URL!);
    return (t, v) => sql.query(t, v);
  })();
  return query(text, values);
}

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
  // No window is longer than a day, so an older row counts for nothing and its hash needn't be kept.
  await run("delete from match_limits where since < now() - interval '1 day'", []);
  return rows.length > 0;
}

/** The sprites as base64 PNGs, by id. */
export async function sprites(ids: string[]): Promise<Map<string, string>> {
  const rows = await run("select id, encode(png, 'base64') as png from reference_sprites where id = any($1)", [ids]);
  // Postgres breaks base64 into lines.
  return new Map(rows.map(({ id, png }) => [String(id), String(png).replaceAll("\n", "")]));
}
