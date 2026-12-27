"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import type { Cleaned, RawPicture } from "@/lib/cleanup-api";
import { type Favourites, filledIn, hasTarget, inWords, missing, PRESET_NAMES, presetOf, PRESETS, presetSettings, type Settings, SIZE, sizesOf, type Step, stepsOf } from "@/lib/cleanup-steps";
import { edgeNote, type Mode, MODES } from "@/lib/generate-api";
import styles from "./cleanup.module.css";

const TALL = 640; // screen pixels the largest figure may take
const GAP = 12;
const NARROW = 560; // below this many pixels the four columns wrap two by two
const CANVAS: Record<Mode, string> = { trainer: "80 x 80", overworld: "32 x 32" };
const src = (picture: RawPicture) => `/api/cleanup?picture=${encodeURIComponent(picture.id)}`;

/** Pick a raw picture, switch the cleanup's steps, see the sprite. */
export function Tuner({ start, favourites, asked }: { start: RawPicture[]; favourites: Favourites; asked?: string }) {
  const [pictures, setPictures] = useState(start);
  // The Match page links with a result's id, which is the last part of the picture's.
  const [chosen, setChosen] = useState(() => start.find(({ id }) => asked && id.endsWith(`/${asked}-raw`)) ?? start[0]);
  // Each sprite type keeps its own switches, so going from one picture to the next keeps them.
  const [byKind, setByKind] = useState<Record<Mode, Settings>>(() => ({
    trainer: presetSettings("standard", "trainer"),
    overworld: presetSettings("standard", "overworld"),
  }));

  if (!chosen) return <p>No raw pictures in the sprite folder yet. Generate one on the Match page.</p>;
  const { kind } = chosen;
  const settings = filledIn(byKind[kind], kind);
  const change = (next: Settings) => setByKind({ ...byKind, [kind]: next });

  return (
    <div className={styles.tool}>
      <Picker pictures={pictures} chosen={chosen} choose={setChosen} refreshed={setPictures} />
      <Results picture={chosen} settings={settings} />
      <Switches kind={kind} settings={settings} change={change} picture={chosen} favourites={favourites} />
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

function Switches({ kind, settings, change, picture, favourites }: {
  kind: Mode;
  settings: Settings;
  change: (settings: Settings) => void;
  picture: RawPicture;
  favourites: Favourites;
}) {
  const [copied, setCopied] = useState("");
  const [saved, setSaved] = useState(favourites);
  const [error, setError] = useState("");
  const favourite = saved[kind];
  const isFavourite = !!favourite && inWords(favourite, kind) === inWords(settings, kind);
  const now = presetOf(settings, kind);

  async function save() {
    const reply = await fetch("/api/cleanup", { method: "PUT", body: JSON.stringify({ kind, settings }) }).catch(() => null);
    setError(reply?.ok ? "" : "The favourite wasn't saved.");
    if (reply?.ok) setSaved((before) => ({ ...before, [kind]: settings }));
  }
  const line = `${picture.id} (${kind}): ${inWords(settings, kind)}`;

  return (
    <section className={styles.switches} aria-label="Cleanup steps">
      <div className={styles.presets} role="group" aria-label="Presets">
        {PRESET_NAMES.map((preset) => (
          <button key={preset} type="button" aria-pressed={now === preset} onClick={() => change(presetSettings(preset, kind))}>
            {PRESETS[preset]}
          </button>
        ))}
        {favourite ? (
          <button type="button" aria-pressed={isFavourite} onClick={() => change(favourite)}>Favourite</button>
        ) : null}
        <span aria-live="polite">{now || isFavourite ? "" : "Custom"}</span>
      </div>
      <ol className={styles.steps}>
        {stepsOf(kind).map((step) => (
          <Fragment key={step.name}>
            <SwitchedStep step={step} kind={kind} settings={settings} change={change} />
            {step.name === "background" ? <SizeStep kind={kind} settings={settings} change={change} /> : null}
          </Fragment>
        ))}
      </ol>
      <div className={styles.presets}>
        <button type="button" disabled={isFavourite} onClick={save}>{isFavourite ? "Saved as favourite" : "Save as favourite"}</button>
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(line).then(() => setCopied(line), () => setCopied(""))}
        >
          {copied === line ? "Copied" : "Copy settings"}
        </button>
      </div>
      <p role="alert" className={styles.error}>{error}</p>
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
          {sizesOf(kind).map(({ name, label }) => (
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

type Made = { result?: Cleaned; error?: string; busy: boolean };

/** One mix on one picture, from the server's cache when it was made before. Without settings it does nothing. */
function useCleaned(picture: RawPicture, settings: Settings | null): Made {
  const [made, setMade] = useState<{ asked: string; picture: string; result?: Cleaned; error?: string }>();
  // The same steps in words give the same sprite, so a switch that does nothing runs nothing.
  const asked = settings && `${picture.id}: ${inWords(settings, picture.kind)}`;
  const body = JSON.stringify({ picture: picture.id, settings });
  const busy = !!asked && made?.asked !== asked;

  useEffect(() => {
    if (!busy) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      const keep = (found: { result?: Cleaned; error?: string }) => setMade({ asked, picture: picture.id, ...found });
      try {
        const response = await fetch("/api/cleanup", { method: "POST", body, signal: stop.signal });
        const reply = (await response.json()) as Cleaned | { error: string };
        keep("error" in reply ? reply : { result: reply });
      } catch {
        if (!stop.signal.aborted) keep({ error: "No answer from the dev server." });
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [asked, body, busy, picture.id]);

  // The last sprite of this picture stays up while the next one is made.
  return { busy, result: made?.picture === picture.id ? made.result : undefined, error: busy ? undefined : made?.error };
}

/** The raw figure, the two fixed presets and the chosen mix, side by side at one scale. */
function Results({ picture, settings }: { picture: RawPicture; settings: Settings }) {
  const { kind } = picture;
  const preset = presetOf(settings, kind);
  // Only the background goes, so the size and the colors are the figure's.
  const raw = useCleaned(picture, { ...presetSettings("raw", kind), background: true });
  const light = useCleaned(picture, presetSettings("light", kind));
  const full = useCleaned(picture, presetSettings("full", kind));
  const own = useCleaned(picture, preset === "light" || preset === "full" ? null : settings);
  const custom = preset === "light" ? light : preset === "full" ? full : own;

  const [width, setWidth] = useState(0);
  const measure = useCallback((panel: HTMLDivElement | null) => {
    if (!panel) return;
    const watch = new ResizeObserver(([{ contentRect }]) => setWidth(contentRect.width));
    watch.observe(panel);
    return () => watch.disconnect();
  }, []);
  const across = width < NARROW ? 2 : 4;

  const box = light.result?.raw_box;
  // One drawn block of the raw figure is as large on the screen as one pixel of a sprite.
  const block = light.result && box ? (box[3] - box[1]) / light.result.drawn[1] : 1;
  const whole: Crop | undefined = box && { left: box[0], top: box[1], width: box[2] - box[0], height: box[3] - box[1] };
  // With the background left in, the sprite is the whole picture, so it is cut to where the figure is.
  const cut = custom.result && whole && !settings.background ? scaled(whole, custom.result.figure[0] / (custom.result.raw_box[2] - custom.result.raw_box[0])) : undefined;
  // At full size a sprite's pixel is a raw one.
  const ownBlock = settings.size === "none" ? block : 1;
  const sizes = [
    whole && [whole.width / block, whole.height / block],
    light.result?.figure,
    full.result?.figure,
    (cut ? [cut.width, cut.height] : custom.result?.figure)?.map((side) => side / ownBlock),
  ].filter((size) => size !== undefined);
  const wide = (width - (across - 1) * GAP) / across;
  const fit = Math.min(...sizes.map(([columns, rows]) => Math.min(wide / columns, TALL / rows)));
  const zoom = fit >= 1 ? Math.floor(fit) : fit;
  const ready = whole && width > 0;

  return (
    <section className={styles.result} aria-label="Result" aria-busy={raw.busy || light.busy || full.busy || custom.busy}>
      <div ref={measure} className={styles.columns} style={{ gap: GAP, gridTemplateColumns: `repeat(${across}, minmax(0, 1fr))` }}>
        <Column name="Raw" made={{ ...raw, error: raw.error ?? light.error }}>
          {ready ? <RawFigure picture={picture} box={whole} scale={zoom / block} /> : null}
        </Column>
        <Column name="Light" made={light}>
          {ready && light.result ? <Figure result={light.result} zoom={zoom} label="Light" /> : null}
        </Column>
        <Column name="Full" made={full}>
          {ready && full.result ? <Figure result={full.result} zoom={zoom} label="Full" /> : null}
        </Column>
        <Column name="Custom" made={custom}>
          {ready && custom.result ? <Figure result={custom.result} zoom={zoom / ownBlock} crop={cut} label="Custom" /> : null}
        </Column>
      </div>
      {custom.result ? <Facts kind={kind} result={custom.result} small={settings.size !== "none"} /> : null}
    </section>
  );
}

function Column({ name, made: { result, error, busy }, children }: { name: string; made: Made; children: React.ReactNode }) {
  return (
    <figure data-busy={busy}>
      {children}
      <figcaption>
        <strong>{name}</strong>
        {error ? <span role="alert">{error}</span> : null}
        {result ? (
          <>
            <span>{result.figure[0]} x {result.figure[1]}</span>
            <span>{result.colors.toLocaleString("en-US")} colors</span>
            {result.figure[1] < result.wanted_rows ? <span>{result.wanted_rows} rows would be too wide</span> : null}
          </>
        ) : busy ? <span>Cleaning</span> : null}
      </figcaption>
    </figure>
  );
}

/** How the chosen mix does on the rules. */
function Facts({ kind, result, small }: { kind: Mode; result: Cleaned; small: boolean }) {
  const rules = Object.entries(result.rules);
  const note = edgeNote(result.edges);
  const list = (wanted: boolean | null) => rules.filter(([, met]) => met === wanted).map(([rule]) => rule).join(", ");
  return (
    <>
      <h2>Custom</h2>
      <dl className={styles.facts}>
        <dt>True size</dt>
        <dd>
          {small ? <div className={styles.true}><Figure result={result} zoom={1} label="Custom at true size" /></div> : null}
          {result.fits ? null : `Too large for ${CANVAS[kind]}`}
        </dd>
        {note ? <><dt>Raw picture</dt><dd>{note}</dd></> : null}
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

type Crop = { left: number; top: number; width: number; height: number };
const scaled = ({ left, top, width, height }: Crop, by: number): Crop => ({ left: left * by, top: top * by, width: width * by, height: height * by });

function RawFigure({ picture, box, scale }: { picture: RawPicture; box: Crop; scale: number }) {
  const [natural, setNatural] = useState(0);
  const { left, top, width, height } = scaled(box, scale);
  return (
    <div className={styles.crop} style={{ width, height }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local file, on the dev server only */}
      <img src={src(picture)} alt="Raw" onLoad={(event) => setNatural(event.currentTarget.naturalWidth)} style={{ width: natural * scale || undefined, left: -left, top: -top }} />
    </div>
  );
}

/** The figure cut out of its canvas, or a part of it. */
function Figure({ result, zoom, crop, label }: { result: Cleaned; zoom: number; crop?: Crop; label: string }) {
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
    <div className={styles.crop} style={{ width: (crop?.width ?? columns) * zoom, height: (crop?.height ?? rows) * zoom }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
      <img
        src={result.sprite}
        alt={label}
        onLoad={(event) => place(event.currentTarget)}
        style={{ width: at.width * zoom || undefined, left: -(at.left + (crop?.left ?? 0)) * zoom, top: -(at.top + (crop?.top ?? 0)) * zoom }}
      />
    </div>
  );
}
