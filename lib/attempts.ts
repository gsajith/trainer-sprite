// How far each attempt to buy a pack gets, for the private page /counts (checkout_events in db/credits.sql). An attempt is a
// random number and nothing else: no row here says who it was, or names an account, a pack or a payment.
import { after } from "next/server";
import type Stripe from "stripe";
import { findCheckout } from "./credits";
import { run, take } from "./match-store";
import { type Counted, sendStages } from "./posthog-stages";
import { isRunId } from "./runs";
import { type Source, sourceOf } from "./visit";

/** What starts an attempt: a press that takes the pack keys out, a press on a pack after an attempt that ended, or one on the page of packs. Rows from before that page can say "account". */
const STARTS = ["make key", "coin slot", "again", "coins page"] as const;
export type Start = (typeof STARTS)[number];
/** An attempt's number and how it started. `photo` says whether one was chosen, which the page of packs doesn't know. `recording` is PostHog's id of the page's recording, and `source` where the visit came from. Neither is kept in the table. */
export type Begin = { attempt: string; detail: Start; photo?: boolean } & Visit;
/** What only PostHog gets of the visit that an attempt belongs to. */
export type Visit = { recording?: string; source?: Source };
export type SpriteEnd = "made" | "failed" | "refused";

/** The stages in their order. "back" is how Stripe's page ended: "paid" when Stripe says so, also of a buyer who never came back, or when it sent them to the address for those who paid. Only "confirmed" means that the coins are there. */
export type Step =
  | { stage: "start"; detail: Start; photo?: boolean }
  | { stage: "pack"; pack: number; guest: boolean }
  | { stage: "checkout"; detail: "opened" | "failed" }
  | { stage: "back"; detail: "paid" | "cancelled" }
  | { stage: "unconfirmed" }
  | { stage: "confirmed" }
  | { stage: "sprite"; detail: SpriteEnd }
  | { stage: "sign-in" };
export type Stage = Step["stage"];
export const STAGES: Stage[] = ["start", "pack", "checkout", "back", "unconfirmed", "confirmed", "sprite", "sign-in"];

/** For the whole site, how often a start is noted, with the press on a pack that may come with it. This bounds how fast the table grows. What Stripe says is always noted. */
export const NOTES = { name: "stages", most: 10_000, hours: 24 };

/** Whether it can be an attempt's number: a random UUID, as a run's is. */
export const isAttempt = (id: unknown): id is string => typeof id === "string" && isRunId(id);

/** Whether it can be a recording's id, which is a UUID with a time in it. A sprite's is another kind, so none gets to PostHog this way. */
const isRecording = (id: unknown): id is string => isAttempt(id) && id[14] === "7";

/** How an attempt started, from what a browser says. Made anew, so nothing else that it sent gets through. */
export function beginOf(said: unknown): Begin | null {
  const { attempt, detail, photo, recording, source: from } = (said ?? {}) as Record<string, unknown>;
  const start = STARTS.find((one) => one === detail);
  const source = sourceOf(from);
  return isAttempt(attempt) && start ? { attempt, detail: start, ...(typeof photo === "boolean" && { photo }), ...(isRecording(recording) && { recording }), ...(Object.keys(source).length > 0 && { source }) } : null;
}
export const startOf = ({ detail, photo }: Begin): Step => ({ stage: "start", detail, photo });

/**
 * Notes stages once the reply is out, so a purchase never waits for it, and a stage that can't be noted is only logged. Each counts
 * once per attempt, but a buyer who backed out and then paid after all has paid. `onlyAfter` is for what a browser says by
 * itself: it adds nothing to an attempt that didn't get that far, so nobody can fill the table with made-up numbers. PostHog gets what was
 * counted, after that.
 */
export function note(attempt: unknown, steps: Step[], onlyAfter?: Stage, visit?: Visit): void {
  if (!isAttempt(attempt)) return;
  later(async () => {
    const begins = !onlyAfter && steps.some(({ stage }) => stage === "start");
    if (begins && !(await take(NOTES))) return console.error("stage of a purchase not counted: the day's limit is reached");
    await save(attempt, steps, onlyAfter, visit);
  });
}

/** Notes that Stripe says this checkout is paid. The checkout carries where the visit came from, because the page can be long gone. */
export const notePaid = ({ metadata }: Stripe.Checkout.Session) =>
  note(metadata?.attempt, [{ stage: "back", detail: "paid" }, { stage: "confirmed" }], undefined, { source: sourceIn(metadata?.source) });

function sourceIn(kept = "{}"): Source {
  try {
    return sourceOf(JSON.parse(kept));
  } catch {
    return {};
  }
}

/** Notes that the guest who bought these packs has signed in. Only Stripe knows which attempts they were. */
export function noteSignIn(checkouts: string[]): void {
  // Each by itself, so one that Stripe doesn't answer for doesn't cost the others.
  for (const id of checkouts)
    later(async () => {
      const { metadata } = await findCheckout(id);
      if (isAttempt(metadata?.attempt)) await save(metadata.attempt, [{ stage: "sign-in" }]);
    });
}

function later(work: () => Promise<unknown>) {
  after(async () => {
    try {
      await work();
    } catch {
      console.error("stage of a purchase not counted: no answer from the database or Stripe"); // the error can quote a setting
    }
  });
}

async function save(attempt: string, steps: Step[], onlyAfter?: Stage, visit?: Visit) {
  const counted = await run(
    `insert into checkout_events as e (attempt, stage, detail, photo, pack, guest)
     select $1::uuid, stage, coalesce(detail, ''), photo, pack, guest
     from jsonb_to_recordset($2::text::jsonb) as step (stage text, detail text, photo boolean, pack smallint, guest boolean)
     where ($3::text is null or exists (select from checkout_events where attempt = $1::uuid and stage = $3::text))
       and not (stage = 'unconfirmed' and exists (select from checkout_events where attempt = $1::uuid and stage = 'confirmed'))
     on conflict (attempt, stage) do update set detail = excluded.detail, at = excluded.at where e.detail = 'cancelled' and excluded.detail = 'paid'
     returning stage, detail, photo, pack, guest, (extract(epoch from at) * 1000)::float as at`,
    [attempt, JSON.stringify(steps), onlyAfter ?? null],
  );
  // Stages that were counted in one go have one time, so each is moved a millisecond further than the stage before it.
  const stages = (counted as unknown as Counted[]).map((one) => ({ ...one, at: one.at + STAGES.indexOf(one.stage) }));
  await sendStages(attempt, stages, visit).catch(() => console.error("stage of a purchase not sent to PostHog"));
}

/** How many attempts got to a stage in one way, by when they started. `wait` is only for "confirmed": the seconds from coming back to the coins, in three groups. */
export type Count = { stage: Stage; detail: string; photo: boolean | null; pack: number | null; guest: boolean | null; wait: string | null; week: number; month: number; ever: number };
export type Attempt = { began: string; steps: { stage: Stage; detail: string; photo: boolean | null; pack: number | null; guest: boolean | null; seconds: number }[] };

const NEWEST = 50;

/** Everything that the page /counts shows. */
export async function counts(): Promise<{ counts: Count[]; newest: Attempt[] }> {
  const [found, rows] = await Promise.all([
    run(
      `with e as (
         select *, min(at) over (partition by attempt) as began, at - max(at) filter (where stage = 'back') over (partition by attempt) as waited from checkout_events
       )
       select stage, detail, photo, pack, guest,
         case when stage = 'confirmed' then case when waited < interval '1 second' then 'at once' when waited < interval '1 minute' then 'within a minute' else 'later' end end as wait,
         (count(*) filter (where began > now() - interval '7 days'))::int as week,
         (count(*) filter (where began > now() - interval '30 days'))::int as month,
         count(*)::int as ever
       from e group by 1, 2, 3, 4, 5, 6`,
      [],
    ),
    run(
      `with newest as (select attempt, min(at) as began from checkout_events group by attempt order by began desc limit ${NEWEST})
       select to_char(began at time zone 'utc', 'YYYY-MM-DD HH24:MI') as began, json_agg(json_build_object(
         'stage', stage, 'detail', detail, 'photo', photo, 'pack', pack, 'guest', guest, 'seconds', extract(epoch from at - began)::float) order by at) as steps
       from newest join checkout_events using (attempt) group by attempt, newest.began order by newest.began desc`,
      [],
    ),
  ]);
  const newest = rows as unknown as Attempt[];
  // By stage and not by time: what the browser reports can arrive after what the server noted.
  for (const { steps } of newest) steps.sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage));
  return { counts: found as unknown as Count[], newest };
}
