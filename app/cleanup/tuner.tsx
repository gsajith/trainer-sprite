"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import type { Cleaned, RawPicture } from "@/lib/cleanup-api";
import { filledIn, hasTarget, inWords, missing, type Preset, PRESETS, presetOf, presetSettings, type Settings, SIZE, type Step, stepsOf } from "@/lib/cleanup-steps";
import { type Mode, MODES } from "@/lib/generate-api";
import styles from "./cleanup.module.css";

const TALL = 560; // screen pixels the larger of the two figures may take
const WIDE = 260;
const CANVAS: Record<Mode, string> = { trainer: "80 x 80", overworld: "32 x 32" };
const src = (picture: RawPicture) => `/api/cleanup?picture=${encodeURIComponent(picture.id)}`;

/** Pick a raw picture, switch the cleanup's steps, see the sprite. */
export function Tuner({ start, asked }: { start: RawPicture[]; asked?: string }) {
  const [pictures, setPictures] = useState(start);
  // The Match page links with a result's id, which is the last part of the picture's.
  const [chosen, setChosen] = useState(() => start.find(({ id }) => asked && id.endsWith(`/${asked}-raw`)) ?? start[0]);
  // Each sprite type keeps its own switches, so going from one picture to the next keeps them.
  const [byKind, setByKind] = useState<Record<Mode, Settings>>(() => ({
    trainer: presetSettings("light", "trainer"),
    overworld: presetSettings("full", "overworld"),
  }));

  if (!chosen) return <p>No raw pictures in the sprite folder yet. Generate one on the Match page.</p>;
  const { kind } = chosen;
  const settings = filledIn(byKind[kind], kind);
  const change = (next: Settings) => setByKind({ ...byKind, [kind]: next });

  return (
    <div className={styles.tool}>
      <Picker pictures={pictures} chosen={chosen} choose={setChosen} refreshed={setPictures} />
      <Result picture={chosen} settings={settings} />
      <Switches kind={kind} settings={settings} change={change} picture={chosen} />
    </div>
  );
}

function Picker({ pictures, chosen, choose, refreshed }: {
  pictures: RawPicture[];
  chosen: RawPicture;
  choose: (picture: RawPicture) => void;
  refreshed: (pictures: RawPicture[]) => void;
}) {
  const [kind, setKind] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const models = [...new Set(pictures.map((picture) => picture.model))].sort();
  const shown = pictures.filter((picture) => (!kind || picture.kind === kind) && (!model || picture.model === model));
  const runs = Map.groupBy(shown, ({ run }) => run);

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/cleanup");
      if (!response.ok) throw new Error();
      refreshed((await response.json()) as RawPicture[]);
    } catch {
      setError("No answer from the dev server.");
    }
    setBusy(false);
  }

  return (
    <section className={styles.picker} aria-label="Raw pictures">
      <div className={styles.filters}>
        <select aria-label="Sprite type" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="">All types</option>
          {Object.entries(MODES).map(([value, name]) => (
            <option key={value} value={value}>{name}</option>
          ))}
        </select>
        <select aria-label="Model" value={model} onChange={(event) => setModel(event.target.value)}>
          <option value="">All models</option>
          {models.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <button type="button" onClick={refresh} disabled={busy}>{busy ? "Refreshing" : "Refresh"}</button>
      </div>
      <p role="alert" className={styles.error}>{error}</p>
      <div className={styles.runs}>
        {shown.length ? null : <p>No picture of this type and model.</p>}
        {[...runs].map(([run, inRun]) => (
          <details key={run} open={run === chosen.run || run === shown[0].run}>
            <summary>{run} ({inRun.length})</summary>
            <div className={styles.thumbs}>
              {inRun.map((picture) => (
                <button key={picture.id} type="button" aria-pressed={picture.id === chosen.id} onClick={() => choose(picture)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local file, on the dev server only */}
                  <img src={src(picture)} alt="" loading="lazy" decoding="async" />
                  <span>{picture.name}</span>
                  <span>{picture.model}</span>
                </button>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

function Switches({ kind, settings, change, picture }: {
  kind: Mode;
  settings: Settings;
  change: (settings: Settings) => void;
  picture: RawPicture;
}) {
  const [copied, setCopied] = useState("");
  const now = presetOf(settings, kind);
  const line = `${picture.id} (${kind}): ${inWords(settings, kind)}`;

  return (
    <section className={styles.switches} aria-label="Cleanup steps">
      <div className={styles.presets} role="group" aria-label="Presets">
        {(Object.entries(PRESETS) as [Preset, string][]).map(([preset, name]) => (
          <button key={preset} type="button" aria-pressed={now === preset} onClick={() => change(presetSettings(preset, kind))}>
            {name}
          </button>
        ))}
        <span aria-live="polite">{now ? "" : "Custom"}</span>
      </div>
      <ol className={styles.steps}>
        {stepsOf(kind).map((step) => (
          <Fragment key={step.name}>
            <SwitchedStep step={step} kind={kind} settings={settings} change={change} />
            {step.name === "background" ? <SizeStep kind={kind} settings={settings} change={change} /> : null}
          </Fragment>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(line).then(() => setCopied(line), () => setCopied(""))}
      >
        {copied === line ? "Copied" : "Copy settings"}
      </button>
    </section>
  );
}

type StepProps = { kind: Mode; settings: Settings; change: (settings: Settings) => void };

function SwitchedStep({ step, kind, settings, change }: StepProps & { step: Step }) {
  const needed = missing(step, settings, kind);
  const thin = settings.size === "none" && (step.name === "outline" || step.name === "lit");
  return (
    <li data-off={!!needed}>
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={!!settings[step.name]}
          onChange={(event) => change({ ...settings, [step.name]: event.target.checked })}
        />
        {step.label}
      </label>
      <p>{needed ? `Does nothing without "${needed}".` : step.about}{thin ? " At full size that is one raw pixel, too thin to see." : null}</p>
      {step.numbers && settings[step.name] && !needed ? (
        <div className={styles.numbers}>
          {step.numbers.map((number) => (
            <NumberBox
              key={`${kind} ${number.name}`}
              label={number.label}
              range={number[kind]}
              value={settings[number.name] as number}
              change={(value) => change({ ...settings, [number.name]: value })}
            />
          ))}
        </div>
      ) : null}
    </li>
  );
}

function SizeStep({ kind, settings, change }: StepProps) {
  const [rows] = SIZE.numbers;
  return (
    <li>
      <label className={styles.size}>
        {SIZE.label}
        <select value={settings.size as string} onChange={(event) => change({ ...settings, size: event.target.value })}>
          {SIZE.options.map(({ name, label }) => (
            <option key={name} value={name}>{label}</option>
          ))}
        </select>
      </label>
      <p>{SIZE.options.find(({ name }) => name === settings.size)!.about}</p>
      {hasTarget(settings) ? (
        <div className={styles.numbers}>
          <label>
            <input type="checkbox" checked={!!settings.inside} onChange={(event) => change({ ...settings, inside: event.target.checked })} />
            {SIZE.inside.label} {CANVAS[kind]}
          </label>
          {settings.inside ? null : (
            <NumberBox key={kind} label={rows.label} range={rows[kind]} value={settings.rows as number} change={(value) => change({ ...settings, rows: value })} />
          )}
        </div>
      ) : null}
    </li>
  );
}

/** Passes a number on only once it is in range, so typing "7" on the way to "76" runs nothing. */
function NumberBox({ label, range: [least, , most], value, change }: {
  label: string;
  range: [number, number, number];
  value: number;
  change: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label>
      {label}
      <input
        type="number"
        min={least}
        max={most}
        value={typed ?? value}
        onChange={(event) => {
          const next = event.target.valueAsNumber;
          const fits = Number.isInteger(next) && next >= least && next <= most;
          setTyped(fits ? null : event.target.value);
          if (fits) change(next);
        }}
        onBlur={() => setTyped(null)}
        aria-invalid={typed !== null}
      />
      {typed === null ? null : `${least} to ${most}`}
    </label>
  );
}

function Result({ picture, settings }: { picture: RawPicture; settings: Settings }) {
  const [made, setMade] = useState<{ asked: string; picture: RawPicture; result?: Cleaned; error?: string }>();
  // The same steps in words give the same sprite, so a switch that does nothing runs nothing.
  const asked = `${picture.id}: ${inWords(settings, picture.kind)}`;
  const body = useMemo(() => JSON.stringify({ picture: picture.id, settings }), [picture, settings]);
  const busy = made?.asked !== asked;

  useEffect(() => {
    if (!busy) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/cleanup", { method: "POST", body, signal: stop.signal });
        const reply = (await response.json()) as Cleaned | { error: string };
        setMade("error" in reply ? { asked, picture, error: reply.error } : { asked, picture, result: reply });
      } catch {
        if (!stop.signal.aborted) setMade({ asked, picture, error: "No answer from the dev server." });
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [asked, body, busy, picture]);

  const result = made?.picture.id === picture.id ? made.result : undefined;
  return (
    <section className={styles.result} aria-label="Result" aria-busy={busy}>
      <p role="alert" className={styles.error}>{busy ? "" : made?.error}</p>
      {result ? <Compare picture={picture} result={result} busy={busy} /> : busy ? <p className={styles.waiting}>Cleaning</p> : null}
    </section>
  );
}

function Compare({ picture, result, busy }: { picture: RawPicture; result: Cleaned; busy: boolean }) {
  const [columns, rows] = result.figure;
  const [left, top, right, bottom] = result.raw_box;
  const [size, setSize] = useState({ width: 0, height: 0 });
  // One drawn block of the raw figure is as large on the screen as one pixel of the sprite.
  const block = (bottom - top) / result.drawn[1];
  const [rawColumns, rawRows] = [(right - left) / block, (bottom - top) / block];
  const fit = Math.min(TALL / Math.max(rows, rawRows), WIDE / Math.max(columns, rawColumns));
  const zoom = fit >= 1 ? Math.floor(fit) : fit;
  const scale = zoom / block;
  const pass = Object.entries(result.rules);
  const list = (wanted: boolean | null) => pass.filter(([, met]) => met === wanted).map(([rule]) => rule).join(", ");

  return (
    <>
      <div className={styles.pair} data-busy={busy}>
        <figure>
          <div className={styles.crop} style={{ width: rawColumns * zoom, height: rawRows * zoom }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a local file, on the dev server only */}
            <img
              src={src(picture)}
              alt="Raw figure"
              onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => setSize({ width, height })}
              style={{ width: size.width * scale || undefined, left: -left * scale, top: -top * scale }}
            />
          </div>
          <figcaption>Raw</figcaption>
        </figure>
        <figure>
          <Figure result={result} zoom={zoom} label="Cleaned figure" />
          <figcaption>Cleaned</figcaption>
        </figure>
        <figure>
          <Figure result={result} zoom={1} label="Cleaned figure at true size" />
          <figcaption>True size</figcaption>
        </figure>
      </div>
      <dl className={styles.facts}>
        <dt>Size</dt>
        <dd>{columns} x {rows} pixels{result.fits ? "" : `, too large for ${CANVAS[picture.kind]}`}</dd>
        <dt>Colors</dt>
        <dd>{result.colors.toLocaleString("en-US")}</dd>
        <dt>Passes</dt>
        <dd>{list(true) || "none"}</dd>
        <dt>Misses</dt>
        <dd>{list(false) || "none"}</dd>
        <dt>Judge by eye</dt>
        <dd>{list(null) || "none"}</dd>
      </dl>
    </>
  );
}

/** The figure cut out of its canvas, feet at the bottom. */
function Figure({ result, zoom, label }: { result: Cleaned; zoom: number; label: string }) {
  const [columns, rows] = result.figure;
  const [at, setAt] = useState({ width: 0, left: 0, top: 0 });
  function place(image: HTMLImageElement) {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width === columns && height === rows) return setAt({ width, left: 0, top: 0 });
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width, height });
    const pen = canvas.getContext("2d")!;
    pen.drawImage(image, 0, 0);
    const clear = pen.getImageData(0, 0, width, height).data;
    let [left, top] = [width, height];
    for (let i = 3; i < clear.length; i += 4)
      if (clear[i]) {
        left = Math.min(left, ((i - 3) / 4) % width);
        top = Math.min(top, Math.floor((i - 3) / 4 / width));
      }
    setAt({ width, left, top });
  }
  return (
    <div className={styles.crop} style={{ width: columns * zoom, height: rows * zoom }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
      <img
        src={result.sprite}
        alt={label}
        onLoad={(event) => place(event.currentTarget)}
        style={{ width: at.width * zoom || undefined, left: -at.left * zoom, top: -at.top * zoom }}
      />
    </div>
  );
}
