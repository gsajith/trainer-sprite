"use client";

import { useState } from "react";
import {
  DEFAULT_MODEL,
  type Generated,
  type GenerateReply,
  type Mode,
  type Model,
  MODELS,
  MODES,
  OVERWORLD_MANNEQUIN,
  type TestFlow,
} from "@/lib/generate-api";
import styles from "./match.module.css";

const dollars = (amount: number) => `$${amount.toFixed(3)}`;
const modes = Object.entries(MODES) as [Mode, string][];
const models = Object.entries(MODELS) as [Model, string][];

/** The local test flow (issue 67): makes a sprite from the photo and the chosen mannequin. */
export function Generator({ photo, mannequin, start }: { photo: Blob; mannequin: string; start: TestFlow }) {
  const [mode, setMode] = useState<Mode>("trainer");
  const [model, setModel] = useState<Model>(DEFAULT_MODEL.trainer);
  const [now, setNow] = useState(start);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<{ result: Generated; cached: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const uses = mode === "overworld" ? OVERWORLD_MANNEQUIN : mannequin;
  const saved = now.earlier.some((old) => old.mode === mode && old.model === model && old.mannequin === uses);
  const price = dollars(now.expected[mode][model]);

  async function generate(force: boolean) {
    setBusy(true);
    setError(null);
    setShown(null);
    const asked = new URLSearchParams({ mode, model, mannequin, ...(force && { force: "1" }) });
    try {
      const response = await fetch(`/api/generate?${asked}`, { method: "POST", body: photo });
      const reply = (await response.json()) as GenerateReply;
      if ("error" in reply) {
        setError(reply.cost === null ? reply.error : `${reply.error} It cost ${dollars(reply.cost)}.`);
        setNow({ ...now, spentToday: reply.spentToday ?? now.spentToday });
      } else {
        const { result, cached, spentToday, expected } = reply;
        setShown({ result, cached });
        setNow({ earlier: cached ? now.earlier : [result, ...now.earlier], spentToday, expected });
      }
    } catch {
      setError("No answer from the dev server. A picture that was on its way is saved with the earlier results.");
    }
    setBusy(false);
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
            <input type="radio" name="model" checked={model === value} onChange={() => setModel(value)} />
            {name}
          </label>
        ))}
      </fieldset>

      <div className={styles.actions}>
        <button type="button" className={styles.primary} disabled={busy} onClick={() => generate(false)}>
          {busy ? "Generating" : saved ? "Show saved sprite" : "Generate sprite"}
        </button>
        {saved ? (
          <button type="button" className={styles.secondary} disabled={busy} onClick={() => generate(true)}>
            Force re-generate
          </button>
        ) : null}
        <p>
          {saved ? `Saved, so free. A new one costs about ${price}.` : `About ${price}.`} Spent today: {dollars(now.spentToday)}.
        </p>
      </div>

      <p role="alert" className={styles.error}>
        {error}
      </p>
      <div aria-live="polite" aria-busy={busy}>
        {busy ? <p className={`${styles.pending} ${styles.waiting}`}>Drawing. This takes 10 to 35 seconds.</p> : null}
        {shown ? <Result {...shown} /> : null}
      </div>

      {now.earlier.length ? (
        <>
          <h2>Earlier results for this photo</h2>
          <ol className={styles.earlier}>
            {now.earlier.map((result) => (
              <li key={result.id}>
                <div className={styles.beforeAfter}>
                  <figure>
                    {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
                    <img src={result.raw} alt="Before cleaning" />
                    <figcaption>Before cleaning</figcaption>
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
                <p>
                  {MODES[result.mode]}, {MODELS[result.model]}, mannequin {result.mannequin}, {dollars(result.cost)}, {when(result.time)}.{" "}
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

/** In a new tab, because this page forgets its photo. */
const CleanupLink = ({ id }: { id: string }) => (
  <a href={`/cleanup?picture=${id}`} target="_blank">
    Tune the cleanup
  </a>
);

const when = (time: string) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function Result({ result, cached }: { result: Generated; cached: boolean }) {
  const pictures = [
    { name: "Cleaned sprite", src: result.sprite, pixels: true },
    { name: "Raw picture", src: result.raw, pixels: false },
    { name: `Mannequin ${result.mannequin}`, src: result.mannequinPicture, pixels: true },
  ];
  return (
    <div className={styles.result}>
      <p>
        <strong>
          {cached ? "Cached. " : ""}
          {result.billed ? "Billed" : "No price reported, counted as"} {dollars(result.cost)}
        </strong>
        , {result.seconds.toFixed(1)} seconds, {MODELS[result.model]}, {when(result.time)}. <CleanupLink id={result.id} />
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
