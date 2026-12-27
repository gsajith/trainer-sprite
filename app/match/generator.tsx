"use client";

import { useEffect, useEffectEvent, useState } from "react";
import {
  type AnyModel,
  DEFAULT_MODEL,
  DEFAULT_WAY,
  edgeNote,
  type Generated,
  type GenerateReply,
  LOCAL,
  type Mode,
  type Model,
  MODELS,
  MODES,
  nameOf,
  OVERWORLD_MANNEQUIN,
  type TestFlow,
  type Way,
  WAYS,
} from "@/lib/generate-api";
import styles from "./match.module.css";

const dollars = (amount: number) => `$${amount.toFixed(amount ? 3 : 2)}`;
const modes = Object.entries(MODES) as [Mode, string][];
const ways = Object.entries(WAYS) as [Way, (typeof WAYS)[Way]][];
const models = Object.entries(MODELS) as [Model, string][];

/** What one model has to show for the last click, and the way that was chosen then. */
type Side = { model: AnyModel; way: Way } & (
  | { state: "waiting" | "drawing" }
  | { state: "failed"; error: string }
  | { state: "busy"; error: string; tries: number; force: boolean }
  | { state: "done"; result: Generated; cached: boolean }
);

/** A busy PC is asked again by itself this often, this many times. */
const RETRY = { seconds: 60, most: 10 };

/** The local test flow (issue 67): makes a sprite from the photo and the chosen mannequin. */
export function Generator({ photo, mannequin, start }: { photo: Blob; mannequin: string; start: TestFlow }) {
  const [mode, setMode] = useState<Mode>("trainer");
  const [model, setModel] = useState<Model>(DEFAULT_MODEL.trainer);
  const [way, setWay] = useState<Way>(DEFAULT_WAY);
  const [now, setNow] = useState(start);
  // A trainer has two, the hosted model's and the local model's. They start again with each click.
  const [sides, setSides] = useState<Side[]>([]);
  const busy = sides.some(({ state }) => state === "waiting" || state === "drawing");

  const uses = mode === "overworld" ? OVERWORLD_MANNEQUIN : mannequin;
  const saved = now.earlier.some((old) => old.mode === mode && old.model === model && old.mannequin === uses);
  const price = dollars(now.expected[mode][model]);

  const show = (side: Side) => setSides((all) => all.map((old) => (old.model === side.model ? side : old)));

  async function draw(by: AnyModel, force: boolean, tries = 0) {
    const side = { model: by, way };
    show({ ...side, state: "drawing" });
    const asked = new URLSearchParams({ mode, model: by, mannequin, way, ...(force && { force: "1" }) });
    try {
      const response = await fetch(`/api/generate?${asked}`, { method: "POST", body: photo });
      const reply = (await response.json()) as GenerateReply;
      if ("error" in reply) {
        const error = reply.cost ? `${reply.error} It cost ${dollars(reply.cost)}.` : reply.error;
        show(reply.busy && tries < RETRY.most ? { ...side, state: "busy", error, tries, force } : { ...side, state: "failed", error });
        setNow((old) => ({ ...old, spentToday: reply.spentToday ?? old.spentToday }));
      } else {
        const { result, cached, spentToday, expected } = reply;
        show({ ...side, state: "done", result, cached });
        setNow((old) => ({ earlier: cached ? old.earlier : [result, ...old.earlier], spentToday, expected }));
      }
    } catch {
      show({ ...side, state: "failed", error: "No answer from the dev server. A picture that was on its way is saved with the earlier results." });
    }
  }

  async function generate(force: boolean) {
    const models: AnyModel[] = mode === "trainer" ? [model, LOCAL] : [model];
    setSides(models.map((each) => ({ model: each, way, state: "waiting" })));
    // One after the other: the local model uses the trait list that the hosted run saves.
    for (const each of models) await draw(each, force);
  }

  return (
    <section className={styles.generator} aria-label="Generate a sprite">
      <fieldset className={styles.choices} disabled={busy}>
        <legend>Output</legend>
        {modes.map(([value, name]) => (
          <label key={value}>
            <input
              type="radio"
              name="mode"
              checked={mode === value}
              onChange={() => {
                setMode(value);
                setModel(DEFAULT_MODEL[value]);
                setSides([]);
              }}
            />
            {name}
          </label>
        ))}
      </fieldset>
      {mode === "overworld" ? <p>Overworld sprites always use mannequin 1A. The match above doesn&apos;t change it.</p> : null}
      <fieldset className={styles.choices} disabled={busy}>
        <legend>Model</legend>
        {models.map(([value, name]) => (
          <label key={value}>
            <input type="radio" name="model" checked={model === value} onChange={() => { setModel(value); setSides([]); }} />
            {name}
          </label>
        ))}
      </fieldset>

      <div className={styles.actions}>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => generate(false)}>
          {busy ? "Generating" : saved ? "Show saved sprite" : "Generate sprite"}
        </button>
        {saved && mode === "overworld" ? (
          <button type="button" className={styles.secondary} disabled={busy} onClick={() => generate(true)}>
            Force re-generate
          </button>
        ) : null}
        <p>
          {saved ? `Saved, so free. A new one costs about ${price}.` : `About ${price}.`} Spent today: {dollars(now.spentToday)}.
        </p>
      </div>

      <div aria-live="polite" aria-busy={busy}>
        {mode === "overworld" ? (
          sides.map((side) =>
            side.state === "done" ? (
              <Result key={side.model} result={side.result} cached={side.cached} />
            ) : (
              <Progress key={side.model} side={side} />
            ),
          )
        ) : sides.length ? (
          <div className={styles.sides}>
            {sides.map((side) => (
              <section key={side.model} className={styles.result} aria-label={nameOf(side.model)}>
                <h3>{nameOf(side.model)}</h3>
                {side.model === LOCAL ? (
                  <fieldset className={styles.choices} disabled={busy}>
                    <legend>What the photo adapter sees, its strength, and the starting mannequin</legend>
                    {ways.map(([name, { sees, adapter_strength, start }]) => (
                      <label key={name}>
                        <input
                          type="radio"
                          name="way"
                          checked={way === name}
                          onChange={() => setWay(name)}
                        />
                        {name}: {sees}, {adapter_strength}, {start ? "plain" : "matched"}
                      </label>
                    ))}
                  </fieldset>
                ) : null}
                {side.state === "done" ? (
                  <Pair {...side} />
                ) : side.state === "busy" && side.way === way ? (
                  <Busy key={side.tries} error={side.error} disabled={busy} again={() => draw(side.model, side.force, side.tries + 1)} />
                ) : (
                  <Progress side={side} />
                )}
                {side.model === LOCAL && side.way !== way ? (
                  <button type="button" className={styles.secondary} disabled={busy} onClick={() => draw(LOCAL, false)}>
                    Draw way {way}, free
                  </button>
                ) : side.state === "done" || side.state === "failed" ? (
                  <button type="button" className={styles.secondary} disabled={busy} onClick={() => draw(side.model, true)}>
                    {side.state === "failed" ? "Try again" : "Force re-generate"}, {side.model === LOCAL ? "free" : `about ${price}`}
                  </button>
                ) : null}
              </section>
            ))}
          </div>
        ) : null}
      </div>

      {now.earlier.length ? (
        <>
          <h2>Earlier results for this photo</h2>
          <ol className={styles.earlier}>
            {now.earlier.map((result) => (
              <li key={result.id}>
                <BeforeAfter result={result} />
                <p>
                  {MODES[result.mode]}, {nameOf(result.model)}, mannequin {result.mannequin}{wayOf(result)}, {dollars(result.cost)}, {when(result.time)}.{" "}
                  <CleanupLink id={result.id} />
                </p>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}

/** Asks again by itself, for as long as it is on the page. */
function Busy({ error, disabled, again }: { error: string; disabled: boolean; again: () => void }) {
  const retry = useEffectEvent(again);
  useEffect(() => {
    const timer = setTimeout(() => retry(), RETRY.seconds * 1000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <p>{error} This page tries again every minute.</p>
      <button type="button" className={styles.secondary} disabled={disabled} onClick={again}>
        Try now
      </button>
    </>
  );
}

function Progress({ side }: { side: Side }) {
  if (side.state === "failed" || side.state === "busy") return <p role="alert" className={styles.error}>{side.error}</p>;
  if (side.state === "waiting") return <p>Starts when the hosted model is done.</p>;
  return (
    <p className={`${styles.pending} ${styles.waiting}`}>
      Drawing. {side.model === LOCAL ? "This takes about a minute." : "This takes 10 to 35 seconds."}
    </p>
  );
}

/** One model's two pictures, with what they took. */
function Pair({ result, cached }: { result: Generated; cached: boolean }) {
  return (
    <>
      <p>
        <strong>
          {result.billed ? "" : "At most "}
          {dollars(result.cost)}, {result.seconds.toFixed(1)} seconds
        </strong>
        {cached ? ", cached" : ""}, mannequin {result.mannequin}{wayOf(result)}, {when(result.time)}. <CleanupLink id={result.id} />
      </p>
      {result.problem && result.sprite ? <p className={styles.error}>{result.problem}</p> : null}
      <BeforeAfter result={result} />
    </>
  );
}

const BeforeAfter = ({ result }: { result: Generated }) => (
  <div className={styles.beforeAfter}>
    <figure>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
      <img src={result.raw} alt="Before cleaning" />
      <figcaption>{withNote("Before cleaning", result)}</figcaption>
    </figure>
    <figure>
      {result.sprite ? (
        // eslint-disable-next-line @next/next/no-img-element -- a data URL
        <img src={result.sprite} alt="After cleaning" className={styles[result.mode]} />
      ) : (
        <p className={styles.error}>{result.problem}</p>
      )}
      <figcaption>After cleaning</figcaption>
    </figure>
  </div>
);

/** In a new tab, because this page forgets its photo. */
const CleanupLink = ({ id }: { id: string }) => (
  <a href={`/cleanup?picture=${id}`} target="_blank">
    Tune the cleanup
  </a>
);

/** A raw picture's caption, which says when the figure runs off it. */
const withNote = (name: string, { edges }: Generated) => [name, edgeNote(edges)].filter(Boolean).join(". ");

const wayOf = ({ way }: Generated) => (way ? `, way ${way}` : "");
const when = (time: string) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function Result({ result, cached }: { result: Generated; cached: boolean }) {
  const pictures = [
    { name: "Cleaned sprite", src: result.sprite, pixels: true },
    { name: withNote("Raw picture", result), src: result.raw, pixels: false },
    { name: `Mannequin ${result.mannequin}`, src: result.mannequinPicture, pixels: true },
  ];
  return (
    <div className={styles.result}>
      <p>
        <strong>
          {cached ? "Cached. " : ""}
          {result.billed ? "Billed" : "No price reported, counted as"} {dollars(result.cost)}
        </strong>
        , {result.seconds.toFixed(1)} seconds, {nameOf(result.model)}, {when(result.time)}. <CleanupLink id={result.id} />
      </p>
      {result.problem ? <p className={styles.error}>{result.problem}</p> : null}
      <div className={styles.pictures}>
        {pictures.map(({ name, src, pixels }) =>
          src ? (
            <figure key={name}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
              <img src={src} alt={name} className={pixels ? styles.pixels : undefined} />
              <figcaption>{name}</figcaption>
            </figure>
          ) : null,
        )}
      </div>
    </div>
  );
}
