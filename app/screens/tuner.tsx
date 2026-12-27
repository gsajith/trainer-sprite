"use client";

import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { COLORS, type Colors, LOOK, textPairs } from "@/lib/look";
import type { Pair } from "@/lib/pairs";
import { PALETTES, type PaletteName } from "@/lib/pixel";
import { load } from "../lineup/figure";
import { classes, Lineup } from "../lineup/lineup";
import { type Action, GROUPS, SCREENS } from "./states";
import styles from "./tuner.module.css";

/** What only this page has: the frame around the screen, and the font until branding picks one. */
const VIEW = { style: "pixel" as "pixel" | "plain", pixelFont: "Jersey 20", pixelColors: "new" as PaletteName, privacy: "short" as "short" | "full", theme: "auto" as "auto" | "light" | "dark", width: "390" as "full" | "320" | "390" | "768", font: "Figtree", wait: 6 };
const START = { ...LOOK, ...VIEW };
type Values = typeof START;
type Key = Exclude<keyof Values, "colors">;

/** `only` is the look that a control belongs to, when the other one has no use for it. */
type Row = { key: Key; name: string; only?: "plain" | "pixel" } & ({ min: number; max: number; step?: number; unit?: string } | { options: Record<string, string | number> } | { flag: true });
const SECTIONS: { name: string; rows: Row[] }[] = [
  {
    name: "Row",
    rows: [
      { key: "people", name: "People", min: 0, max: 8 },
      { key: "row", name: "On a phone, the row", options: { "one example beside you": "beside", "you in the middle": "middle", swipes: "swipe" } },
      { key: "gap", name: "Space between, phone", min: 0, max: 96, unit: "px" },
      { key: "gapWide", name: "Space between, desktop", min: 0, max: 160, unit: "px" },
    ],
  },
  {
    name: "Photo and sprite",
    rows: [
      { key: "photo", name: "Photo height, phone", min: 100, max: 320, step: 4, unit: "px" },
      { key: "photoWide", name: "Photo height, desktop", min: 140, max: 440, step: 4, unit: "px" },
      { key: "mini", name: "Sprite, phone", min: 1, max: 4, unit: "x" },
      { key: "miniWide", name: "Sprite, desktop", min: 1, max: 5, unit: "x" },
      { key: "side", name: "Sprite stands", options: { right: "right", left: "left" } },
      { key: "overlap", name: "Sprite over the photo", min: 0, max: 100, step: 5, unit: "%" },
      { key: "drop", name: "Sprite in front by", min: 0, max: 60, unit: "px" },
      { key: "sticker", name: "Sticker edge", flag: true },
      { key: "stickerWidth", name: "Sticker edge width", min: 1, max: 3, unit: " art px" },
      { key: "shadow", name: "Shadow under sprite", flag: true },
      { key: "shape", only: "plain", name: "Photo, at its widest", options: { "3:4": "3 / 4", "4:5": "4 / 5", square: "1 / 1" } },
      { key: "corner", only: "plain", name: "Photo corners", min: 0, max: 40, unit: "px" },
    ],
  },
  {
    name: "Waiting",
    rows: [
      { key: "waiting", name: "Blocks", options: { shuffle: "shuffle", "build up": "build", rain: "rain" } },
      { key: "tick", name: "One change every", min: 40, max: 600, step: 10, unit: "ms" },
      { key: "loop", name: "Build up takes", min: 1000, max: 12000, step: 250, unit: "ms" },
      { key: "block", name: "Block size", options: { "4": 4, "5": 5, "8": 8, "10": 10 } },
      { key: "blockColors", name: "Block colors", options: { "from the photo": "photo", "our own": "colors" } },
      { key: "hop", name: "The others hop", flag: true },
      { key: "hopTime", name: "One round of hops", min: 1000, max: 8000, step: 100, unit: "ms" },
      { key: "reveal", name: "Sprite appears over", min: 0, max: 3000, step: 50, unit: "ms" },
      { key: "wait", name: "Pretend wait here", min: 1, max: 30, unit: "s" },
    ],
  },
  {
    name: "Done",
    rows: [
      { key: "yours", name: "Yours grows to, phone", min: 1, max: 5, unit: "x" },
      { key: "yoursWide", name: "Yours grows to, desktop", min: 1, max: 6, unit: "x" },
      { key: "move", name: "The move takes", min: 0, max: 3000, step: 50, unit: "ms" },
      { key: "moves", name: "It moves", options: { smoothly: "eased", "in steps": "stepped" } },
      { key: "under", name: "Space under the headline", min: 0, max: 160, step: 4, unit: "px" },
      { key: "away", name: "Space to the others, phone", min: 0, max: 200, step: 4, unit: "px" },
      { key: "awayWide", name: "Space to the others, desktop", min: 0, max: 700, step: 4, unit: "px" },
      { key: "others", name: "The others' photos shrink to", min: 30, max: 100, unit: "%" },
      { key: "othersSprite", name: "The others' sprites, phone", min: 1, max: 4, unit: "x" },
      { key: "othersSpriteWide", name: "The others' sprites, desktop", min: 1, max: 5, unit: "x" },
      { key: "headline", name: "Headline", options: { "moves up": "up", "is gone": "gone" } },
      { key: "fade", name: "The others fade by", min: 0, max: 100, step: 5, unit: "%" },
      { key: "primary", name: "Main button", options: { Download: "download", "Make another": "another" } },
    ],
  },
  {
    name: "Night",
    rows: [
      { key: "stars", only: "pixel", name: "Star count", min: 0, max: 100, unit: "%" },
      { key: "starlight", only: "pixel", name: "Star brightness", min: 0, max: 100, unit: "%" },
      { key: "twinkle", only: "pixel", name: "Stars twinkling, up to", min: 0, max: 50 },
    ],
  },
  {
    name: "Colors, type and words",
    rows: [
      { key: "pixelColors", only: "pixel", name: "Colors", options: { new: "new", first: "first" } },
      { key: "font", only: "plain", name: "Font", options: { Bricolage: "Bricolage", Figtree: "Figtree", System: "System" } },
      { key: "pixelFont", only: "pixel", name: "Font", options: { "Jersey 20": "Jersey 20", Pixelify: "Pixelify", Silkscreen: "Silkscreen", DotGothic: "DotGothic" } },
      { key: "title", name: "Headline, phone", min: 24, max: 64, unit: "px" },
      { key: "titleWide", name: "Headline, desktop", min: 32, max: 120, unit: "px" },
      { key: "privacy", name: "Photo text", options: { short: "short", full: "full" } },
    ],
  },
];
const PARTS = { wall: "Wall", floor: "Floor", ink: "Text", action: "Button", actionInk: "Button text" };

const darkQuery = "(prefers-color-scheme: dark)";
const onSystem = (change: () => void) => {
  const query = matchMedia(darkQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};

/** The real screen with every value on a control. The address holds the state and what was changed. */
export function Tuner({ pairs, you, fonts }: { pairs: Pair[]; you: Pair; fonts: Record<string, string> }) {
  const [id, setId] = useState("empty");
  const [values, setValues] = useState<Values>(START);
  const [past, setPast] = useState<Values[]>([]);
  const [own, setOwn] = useState<string>();
  const [open, setOpen] = useState(false);
  const [bare, setBare] = useState(true);
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const view = useRef<HTMLElement>(null);
  const systemDark = useSyncExternalStore(onSystem, () => matchMedia(darkQuery).matches, () => false);
  const dark = values.theme === "auto" ? systemDark : values.theme === "dark";
  const scheme = dark ? "dark" : "light";
  const screen = SCREENS.find((one) => one.id === id) ?? SCREENS[0];

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    setId(query.get("state") ?? "empty");
    setValues(read(query.get("look")));
    setBare(query.has("bare"));
    setOpen(matchMedia("(min-width: 60rem)").matches);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => history.replaceState(null, "", address(id, values, bare)), 200); // Safari refuses over 100 in 10 seconds
    return () => clearTimeout(timer);
  }, [ready, id, values, bare]);

  // Only after a press on this page, so that a link to a waiting state stays there.
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      setPlaying(false);
      setId("done");
    }, values.wait * 1000);
    return () => clearTimeout(timer);
  }, [playing, values.wait]);

  // The open controls take a third of a phone, so the row moves into what is left.
  useEffect(() => {
    if (open) view.current?.querySelector("[data-row] [data-left]")?.scrollIntoView({ block: "center" });
  }, [open]);

  function show(next: string) {
    setId(next);
    setPlaying(false);
  }
  function play() {
    setId("waiting");
    setPlaying(true);
  }
  /** A drag on one slider is one step to undo. */
  function change(next: Partial<Values>, step = true) {
    if (step) setPast((all) => [...all.slice(-49), values]);
    setValues({ ...values, ...next });
  }
  function press({ to }: Action) {
    if (to === "pick") picker.current?.click();
    else if (to === "small") save(you.sprite, "sprite.png");
    else if (to === "large") enlarge(you.sprite).then((url) => url && save(url, "sprite-large.png"));
    else if (to === "waiting") play();
    else show(to);
  }
  async function copy() {
    const link = new URL(address(id, values, false), location.href).href;
    // The clipboard needs https, which the address on the phone doesn't have.
    if (navigator.clipboard) await navigator.clipboard.writeText(link);
    else prompt("Copy this link", link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const { primary, second, also } = screen;
  const swap = second && values.primary === "another";
  const button = (action: Action | undefined, className: string) =>
    action ? (
      <button key={action.label} type="button" className={className} onClick={() => press(action)}>
        {action.label}
      </button>
    ) : null;
  const colors = values.colors;
  const pixel = values.style === "pixel" ? { colors: PALETTES[values.pixelColors][dark ? "night" : "day"], night: dark, font: fonts[values.pixelFont], em: values.pixelFont === "Jersey 20" ? 34 : 1 } : undefined;
  const css = classes(pixel);
  const facts = "Your photo goes to TypeSafe, Google and OpenAI, whose models read it and draw the sprite. This site doesn't store or log it. It keeps the sprite for 30 days, with a fingerprint that recognizes the same photo but can't show it.";

  return (
    <div className={styles.page} data-bare={bare} data-open={open} style={{ colorScheme: values.theme === "auto" ? "light dark" : values.theme }}>
      <main ref={view} className={styles.view} hidden={!ready}>
        <div className={styles.screen} style={{ "--width": values.width === "full" ? "none" : `${values.width}px`, "--font": fonts[values.font] } as CSSProperties}>
          <Lineup
            key={`${scheme}${JSON.stringify(colors)}`}
            look={values}
            pixel={pixel}
            pairs={pairs}
            you={{ photo: screen.photo ? (own ?? you.photo) : undefined, sprite: screen.sprite ? you.sprite : undefined, busy: screen.busy }}
            account={screen.account ? button({ label: screen.account, to: screen.account === "Sign in" ? "member" : "pack" }, css("quiet")) : null}
            title={screen.title}
            text={screen.text}
            problem={screen.problem}
            onFrame={primary?.to === "pick" ? () => press(primary) : undefined}
          >
            {screen.code ? (
              <form className={css("code")} onSubmit={(event) => (event.preventDefault(), show("empty"))}>
                <label htmlFor="code">Access code</label>
                <input id="code" type="password" autoComplete="off" />
                <button className={css("primary")}>Open</button>
              </form>
            ) : null}
            {button(swap ? second : primary, css("primary"))}
            {button(swap ? primary : second, css("second"))}
            {also ? <div className={css("also")}>{also.map((action) => button(action, css("quiet")))}</div> : null}
            {screen.privacy && values.privacy === "full" ? <p className={css("privacy")}>{facts}</p> : null}
            {screen.privacy && values.privacy === "short" ? (
              <div className={css("privacy")}>
                Your photo goes to TypeSafe, Google and OpenAI to be drawn. We don&apos;t store it. Your sprite is kept for 30 days.
                <details>
                  <summary>How photos are handled</summary>
                  {facts}
                </details>
              </div>
            ) : null}
          </Lineup>
        </div>
      </main>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (own) URL.revokeObjectURL(own);
          setOwn(URL.createObjectURL(file)); // stays in the browser
          show(screen.account?.endsWith("credits") ? "member-chosen" : "chosen");
        }}
      />
      {bare ? null : (
        <aside className={styles.tools} aria-label="Controls">
          <div className={styles.bar}>
            <select aria-label="State" value={screen.id} onChange={(event) => show(event.target.value)}>
              {GROUPS.map((group) => (
                <optgroup key={group.name} label={group.name}>
                  {group.screens.map((one) => (
                    <option key={one.id} value={one.id}>
                      {one.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button type="button" onClick={play}>
              Play
            </button>
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Hide" : "Tune"}
            </button>
          </div>
          {open ? (
            <div className={styles.panel}>
              <div className={styles.bar}>
                <button type="button" disabled={!past.length} onClick={() => (setValues(past.at(-1)!), setPast(past.slice(0, -1)))}>
                  Undo
                </button>
                <button type="button" onClick={() => change(START)}>
                  Reset all
                </button>
                <button type="button" onClick={copy}>
                  {copied ? "Copied" : "Copy link"}
                </button>
              </div>
              <Choice name="Look" value={values.style} options={{ pixel: "pixel", plain: "plain" }} onChange={(style) => change({ style } as Partial<Values>)} />
              <Choice name="Theme" value={values.theme} options={{ auto: "auto", light: "light", dark: "dark" }} onChange={(theme) => change({ theme } as Partial<Values>)} />
              <Choice name="Width" value={values.width} options={{ full: "full", "320": "320", "390": "390", "768": "768" }} onChange={(width) => change({ width } as Partial<Values>)} />
              {SECTIONS.filter(({ rows }) => rows.some(({ only }) => !only || only === values.style)).map((section) => (
                <details key={section.name} open={section.name === "Photo and sprite"}>
                  <summary>{section.name}</summary>
                  {section.rows.filter(({ only }) => !only || only === values.style).map((row) => {
                    const set = (value: unknown, step?: boolean) => change({ [row.key]: value } as Partial<Values>, step);
                    const changed = values[row.key] !== START[row.key];
                    if ("options" in row) return <Choice key={row.key} name={row.name} changed={changed} value={values[row.key]} options={row.options} onChange={set} />;
                    if ("flag" in row)
                      return (
                        <label key={row.key} className={styles.flag} data-changed={changed}>
                          {row.name}
                          <input type="checkbox" checked={!!values[row.key]} onChange={(event) => set(event.target.checked)} />
                        </label>
                      );
                    return <Slider key={row.key} row={row} changed={changed} value={values[row.key] as number} onStart={() => setPast((all) => [...all.slice(-49), values])} onChange={(value) => set(value, false)} />;
                  })}
                </details>
              ))}
              {pixel ? null : (
              <details>
                <summary>Colors, {scheme}</summary>
                <Choice
                  name="Set"
                  value={Object.entries(COLORS).find(([, set]) => JSON.stringify(set) === JSON.stringify(colors))?.[0]}
                  options={Object.fromEntries(Object.keys(COLORS).map((name) => [name, name]))}
                  onChange={(name) => change({ colors: COLORS[name as keyof typeof COLORS] })}
                />
                {Object.entries(PARTS).map(([part, name]) => (
                  <label key={part} className={styles.flag}>
                    {name}
                    <input
                      type="color"
                      value={colors[scheme][part as keyof typeof PARTS]}
                      onChange={(event) => change({ colors: { ...colors, [scheme]: { ...colors[scheme], [part]: event.target.value } } })}
                    />
                  </label>
                ))}
                {textPairs(colors[scheme]).map(({ name, ratio }) => (
                  <p key={name} className={styles.ratio} data-fails={ratio < 4.5}>
                    {name}: {ratio.toFixed(1)}, {ratio < 4.5 ? "too faint, needs 4.5" : "readable"}
                  </p>
                ))}
              </details>
              )}
            </div>
          ) : null}
        </aside>
      )}
    </div>
  );
}

const save = (href: string, download: string) => Object.assign(document.createElement("a"), { href, download }).click();

/** Like the site's large file: 1024 pixels, clear around the sprite, and each of the sprite's pixels 12 wide. */
async function enlarge(sprite: string): Promise<string | undefined> {
  const picture = await load(sprite);
  const context = Object.assign(document.createElement("canvas"), { width: 1024, height: 1024 }).getContext("2d");
  if (!picture || !context) return;
  context.imageSmoothingEnabled = false;
  context.drawImage(picture, 32, 32, 960, 960);
  return context.canvas.toDataURL();
}

function Slider({ row, value, changed, onStart, onChange }: { row: Row; value: number; changed: boolean; onStart: () => void; onChange: (value: number) => void }) {
  if (!("min" in row)) return null;
  return (
    <label className={styles.slider} data-changed={changed}>
      <span>{row.name}</span>
      <b>
        {value}
        {row.unit}
      </b>
      <input type="range" aria-label={row.name} aria-valuetext={`${value} ${row.unit ?? ""}`} min={row.min} max={row.max} step={row.step ?? 1} value={value} onPointerDown={onStart} onKeyDown={(event) => event.key.startsWith("Arrow") && !event.repeat && onStart()} onChange={(event) => onChange(event.target.valueAsNumber)} />
    </label>
  );
}

function Choice<T extends string | number>({ name, value, options, changed, onChange }: { name: string; value: unknown; options: Record<string, T>; changed?: boolean; onChange: (value: T) => void }) {
  return (
    <div className={styles.choice} role="group" aria-label={name} data-changed={changed}>
      <span>{name}</span>
      <div>
        {Object.entries(options).map(([label, option]) => (
          <button key={label} type="button" aria-pressed={value === option} onClick={() => onChange(option)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function address(id: string, values: Values, bare: boolean): string {
  const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(START[key as keyof Values])));
  const query = new URLSearchParams({ state: id });
  if (Object.keys(changed).length) query.set("look", JSON.stringify(changed));
  if (bare) query.set("bare", "");
  return `/screens?${query}`;
}

/** Only values this page has, so a link from an older version still opens. */
function read(look: string | null): Values {
  try {
    const saved = Object.entries(JSON.parse(look ?? "{}") as Partial<Values & { colors: Colors }>);
    return { ...START, ...Object.fromEntries(saved.filter(([key, value]) => key in START && typeof value === typeof START[key as keyof Values])) };
  } catch {
    return START;
  }
}
