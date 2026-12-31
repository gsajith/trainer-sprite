"use client";

import { type CSSProperties, type MouseEvent, useEffect, useRef, useState } from "react";
import type { CreatureSource } from "@/lib/creatures";
import type { Shape } from "@/lib/fake-sprite";
import { LOOK } from "@/lib/look";
import type { Pair } from "@/lib/pairs";
import { load } from "../lineup/figure";
import { Tuning, useNight } from "../lineup/lineup";
import { SpriteScreen } from "../sprite-screen";
import { GROUPS, type Low, SCREENS, showsSprite } from "./states";
import { stay } from "./stay";
import { setSpeed } from "./speed";
import styles from "./tuner.module.css";

/** What only this page has: the frame around the screen, the fonts to compare, and whose sprite it shows. */
const VIEW = { pixelFont: "Pixelify", theme: "auto" as "auto" | "light" | "dark", width: "390" as "full" | "320" | "390" | "768", wait: 22, sprite: "person" as Shape };
const START = { ...LOOK, ...VIEW };
/** For scripts/screens.ts and scripts/sprite-fit.ts, which read it from the list of states. */
const WITH_SPRITE = new Set(SCREENS.filter(showsSprite));
const ARRANGED = new Set(SCREENS.flatMap((one) => ("arranged" in one ? [one.id] : [])));
type Values = typeof START;
type Key = keyof Values;

/** The section that a link with `arrive` opens. */
const ARRIVES = "Sprite arrives";
const [JIGGLES, HEADER] = ["Sprite jiggles", "Header"]; // and these for one with `jiggle`

type Row = { key: Key; name: string } & ({ min: number; max: number; step?: number; unit?: string } | { options: Record<string, string | number> } | { flag: true });
const SECTIONS: { name: string; rows: Row[] }[] = [
  {
    name: "Row",
    rows: [
      { key: "people", name: "People", min: 0, max: 8 },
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
      { key: "overlap", name: "Sprite over the photo", min: 0, max: 100, step: 5, unit: "%" },
      { key: "drop", name: "Sprite in front by", min: 0, max: 60, unit: "px" },
      { key: "sticker", name: "Sticker edge", flag: true },
      { key: "stickerWidth", name: "Sticker edge width", min: 1, max: 3, unit: " art px" },
      { key: "shadow", name: "Shadow under sprite", flag: true },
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
    ],
  },
  {
    name: "Done",
    rows: [
      { key: "yours", name: "Yours grows to, phone", min: 1, max: 5, unit: "x" },
      { key: "yoursWide", name: "Yours grows to, desktop", min: 1, max: 6, unit: "x" },
      { key: "groupYours", name: "A group's grows to, phone", min: 1, max: 4, unit: "x" },
      { key: "groupYoursWide", name: "A group's grows to, desktop", min: 1, max: 6, unit: "x" },
      { key: "move", name: "The move takes", min: 0, max: 3000, step: 50, unit: "ms" },
      { key: "moves", name: "It moves", options: { smoothly: "eased", "in steps": "stepped" } },
      { key: "under", name: "Space under the headline", min: 0, max: 160, step: 4, unit: "px" },
      { key: "away", name: "Space to the others, phone", min: 0, max: 200, step: 4, unit: "px" },
      { key: "awayWide", name: "Space to the others, desktop", min: 0, max: 700, step: 4, unit: "px" },
      { key: "others", name: "The others' photos shrink to", min: 30, max: 100, unit: "%" },
      { key: "othersSprite", name: "The others' sprites, phone", min: 1, max: 4, unit: "x" },
      { key: "othersSpriteWide", name: "The others' sprites, desktop", min: 1, max: 5, unit: "x" },
    ],
  },
  {
    name: "Machine",
    rows: [
      { key: "coinTurn", name: "The coin turns in", min: 200, max: 3000, step: 50, unit: "ms" },
      { key: "signAt", name: "Bar and flips start at", min: 0, max: 2000, step: 50, unit: "ms" },
      { key: "flip", name: "One example flips in", min: 50, max: 2000, step: 50, unit: "ms" },
      { key: "flipGap", name: "The next one starts after", min: 0, max: 600, step: 10, unit: "ms" },
      { key: "growAt", name: "The machine grows at", min: 0, max: 4000, step: 50, unit: "ms" },
      { key: "grow", name: "It grows in", min: 50, max: 3000, step: 50, unit: "ms" },
      { key: "usual", name: "The bar fills in", min: 2, max: 60, unit: "s" },
      { key: "wait", name: "Pretend wait here", min: 1, max: 60, unit: "s" },
      { key: "swap", name: "The way back flips in", min: 50, max: 2000, step: 50, unit: "ms" },
      { key: "back", name: "The way back takes", min: 10, max: 200, step: 5, unit: "%" },
    ],
  },
  {
    name: ARRIVES,
    rows: [
      { key: "fall", name: "All pixels fall in", min: 200, max: 5000, step: 50, unit: "ms" },
      { key: "pixelDrop", name: "One pixel falls in", min: 50, max: 1500, step: 25, unit: "ms" },
      { key: "scatter", name: "Pixels fall mixed up", min: 0, max: 100, step: 5, unit: "%" },
      { key: "fallSize", name: "Sprite fills the box", min: 40, max: 100, step: 2, unit: "%" },
      { key: "rest", name: "It rests in the box", min: 0, max: 2000, step: 50, unit: "ms" },
      { key: "travel", name: "It travels in", min: 100, max: 3000, step: 25, unit: "ms" },
      { key: "lift", name: "Its way rises by", min: -100, max: 200, step: 2, unit: "px" },
      { key: "controlsAt", name: "First control after", min: 0, max: 3000, step: 25, unit: "ms" },
      { key: "stagger", name: "Next control after", min: 0, max: 400, step: 5, unit: "ms" },
      { key: "control", name: "One control comes in", min: 50, max: 2000, step: 10, unit: "ms" },
    ],
  },
  {
    name: HEADER,
    rows: [
      { key: "header", name: "Small header, phone", min: 24, max: 54, unit: "px" },
      { key: "headerWide", name: "Small header, desktop", min: 24, max: 73, unit: "px" },
      { key: "headerGap", name: "Space under it", min: 0, max: 24, unit: "px" },
    ],
  },
  {
    name: JIGGLES,
    rows: [
      { key: "jiggleHeight", name: "It hops up by", min: 1, max: 20, step: 0.5, unit: " art px" },
      { key: "jiggleTime", name: "One jiggle takes", min: 100, max: 3000, step: 25, unit: "ms" },
      { key: "jiggleHops", name: "Hops in a jiggle", min: 1, max: 6 },
      { key: "jiggleAfter", name: "First one after", min: 0, max: 10000, step: 100, unit: "ms" },
      { key: "jiggleEvery", name: "Then one every", min: 500, max: 15000, step: 100, unit: "ms" },
      { key: "jiggles", name: "Jiggles in all", min: 0, max: 10 },
    ],
  },
  {
    name: "Out of coins",
    rows: [
      { key: "tileFlip", name: "One tile flips away in", min: 50, max: 1000, step: 10, unit: "ms" },
      { key: "tileGap", name: "The next one starts after", min: 0, max: 400, step: 10, unit: "ms" },
      { key: "backGap", name: "On the way back after", min: 0, max: 400, step: 10, unit: "ms" },
      { key: "chestPop", name: "The chest pops up in", min: 50, max: 1000, step: 10, unit: "ms" },
      { key: "wordsAt", name: "The words follow after", min: 0, max: 1000, step: 10, unit: "ms" },
      { key: "linkAt", name: "The link follows after", min: 0, max: 1500, step: 10, unit: "ms" },
    ],
  },
  {
    name: "Type",
    rows: [
      { key: "pixelFont", name: "Font", options: { Pixelify: "Pixelify", "Jersey 20": "Jersey 20", Silkscreen: "Silkscreen", DotGothic: "DotGothic" } },
      { key: "title", name: "Headline, phone", min: 24, max: 64, unit: "px" },
      { key: "titleWide", name: "Headline, desktop", min: 32, max: 120, unit: "px" },
    ],
  },
];
/** The real screen with every value on a control. The address holds the state and what was changed. */
export function Tuner({ pairs, you, low, groups, creatures, fonts }: { pairs: Pair[]; you: Pair; low: Low; creatures: CreatureSource; groups: Record<string, Pair>; fonts: Record<string, string> }) {
  const [id, setId] = useState("empty");
  const [values, setValues] = useState<Values>(START);
  const [past, setPast] = useState<Values[]>([]);
  const [own, setOwn] = useState<string>();
  const [open, setOpen] = useState(false);
  const [bare, setBare] = useState(true);
  const [plays, setPlays] = useState(false);
  const [fills, setFills] = useState(false);
  const [arrives, setArrives] = useState<"arrive" | "jiggle">();
  const [round, setRound] = useState(0);
  const [again, setAgain] = useState(0);
  const [buying, setBuying] = useState(false);
  const mainKey = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  // The state after the wait. Only after a press on this page or with `play`, so that another link to a waiting state stays there.
  const [playing, setPlaying] = useState<string>();
  const [copied, setCopied] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const system = useNight();
  const night = values.theme === "auto" ? system : values.theme === "dark";
  const { photo, sprite } = groups[values.sprite] ?? you; // also for an address that names one that isn't there
  // A group's list is mixed, because everybody has sprites of one person too.
  const all = [...new Set([sprite, you.sprite, ...(sprite === you.sprite ? [] : Object.values(groups).map((one) => one.sprite)), ...pairs.map((one) => one.sprite)])];
  const list = Array.from({ length: 12 }, (_, i) => all[i % all.length]);
  const [scaled, setScaled] = useState(sprite);
  const screen = SCREENS.find((one) => one.id === id) ?? SCREENS[0];

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const first = query.get("state") ?? "empty";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only there after the first render
    setId(first);
    setBuying(!!opens(first));
    setValues(read(query.get("look")));
    setBare(query.has("bare"));
    setPlays(query.has("play"));
    const opened = SCREENS.find((one) => one.id === first);
    if (query.has("play") && first.startsWith("waiting") && opened && "next" in opened) setPlaying(opened.next); // there is no key to press
    setFills(query.has("fill"));
    setArrives(query.has("arrive") ? "arrive" : query.has("jiggle") ? "jiggle" : undefined);
    setOpen(matchMedia("(min-width: 60rem)").matches);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || plays || fills) return; // a reload plays it again
    const timer = setTimeout(() => history.replaceState(null, "", address(id, values, bare, arrives)), 200); // Safari refuses over 100 in 10 seconds
    return () => clearTimeout(timer);
  }, [ready, id, values, bare, plays, fills, arrives]);

  // A link with `play` presses the key by itself, once the pictures are there.
  useEffect(() => {
    if (!plays || !ready) return;
    const timer = setTimeout(() => mainKey.current?.click(), 1200);
    return () => clearTimeout(timer);
  }, [plays, ready]);

  useEffect(() => {
    enlarge(sprite).then((large) => large && setScaled(large));
  }, [sprite]);

  const looks = id === "checking";
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(
      () => {
        if (looks && !opens(playing)) return setId("waiting");
        setPlaying(undefined);
        setId(playing);
        setBuying(!!opens(playing));
      },
      looks ? 1000 : values.wait * 1000,
    );
    return () => clearTimeout(timer);
  }, [playing, looks, values.wait]);

  // How fast everything moves, for a close look. It is not part of a link.
  const [speed, setSpeedShown] = useState(100);
  const played = useRef(false);
  // A link with `arrive` starts at the wait, and the sprite is there a moment later. One with `jiggle` starts at the finished sprite. Each plays again after a change, and with R.
  useEffect(() => {
    if (!arrives || !ready) return;
    const first = arrives === "arrive" ? "waiting" : "done";
    // The first time the page already stands at the start, so nothing is drawn anew: that would play the start's own motion twice.
    const anew = () => {
      if (played.current) setRound((now) => now + 1);
      played.current = true;
      setId(first);
    };
    const timers = [setTimeout(anew, 250), setTimeout(() => setId("done"), 1500)];
    return () => timers.forEach(clearTimeout);
  }, [arrives, ready, values, again]);
  useEffect(() => {
    if (!arrives) return;
    const press = (event: KeyboardEvent) => event.key.toLowerCase() === "r" && !event.metaKey && !event.ctrlKey && setAgain((now) => now + 1);
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [arrives]);

  // The open controls take a third of a phone, so the row moves into what is left.
  useEffect(() => {
    if (open) view.current?.querySelector("[data-left]")?.scrollIntoView({ block: "center" });
  }, [open]);

  function show(next: string) {
    setArrives(undefined);
    setId(next);
    setBuying(!!opens(next));
    setPlaying(undefined);
  }
  /** From the list. The editor reads an arrangement only as it opens, so it opens anew for one, and after one. */
  function choose(next: string) {
    if (ARRANGED.has(id) || ARRANGED.has(next)) setRound((now) => now + 1);
    show(next);
  }
  /** With `fill` in the address, a press on the empty spot puts the made-up photo in and a press on the photo takes it out, without the file picker. */
  function fill(event: MouseEvent) {
    if (!(event.target as Element).closest("[data-part]:not([data-example])")) return;
    event.stopPropagation();
    show(id === "empty" ? "chosen" : "empty");
  }
  function play(then = "done") {
    setId("checking");
    setPlaying(then);
  }
  /** A drag on one slider is one step to undo. */
  function change(next: Partial<Values>, step = true) {
    if (step) setPast((all) => [...all.slice(-49), values]);
    setValues({ ...values, ...next });
  }
  async function copy() {
    const link = new URL(address(id, values, false, arrives), location.href).href;
    // The clipboard needs https, which the address on the phone doesn't have.
    if (navigator.clipboard) await navigator.clipboard.writeText(link);
    else prompt("Copy this link", link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const sample = { pairs, sprite, scaled, list, low, creatures };
  const font = { "--pixel-font": fonts[values.pixelFont] } as CSSProperties;
  return (
    <div className={styles.page} data-bare={bare} data-open={open} style={{ colorScheme: values.theme === "auto" ? "light dark" : values.theme }}>
      <div className={styles.frame} style={{ "--width": values.width === "full" ? "none" : `${values.width}px` } as CSSProperties}>
        <div ref={view} className={styles.view} data-view hidden={!ready}>
          <div className={styles.screen} onClickCapture={(event) => (fills ? fill(event) : stay(event, "page" in screen && !screen.live))}>
            <Tuning value={{ look: values, night, style: font }}>
              {"page" in screen ? (
                screen.page(sample)
              ) : (
                <SpriteScreen
                  key={`${night} ${round} ${ready}`}
                  account={screen.account}
                  state={screen.state(sample)}
                  theirs={screen.theirs}
                  photo={screen.photo ? (screen.photo === "low" ? low.photo : (own ?? photo)) : undefined}
                  left={screen.left ?? (arrives === "arrive" ? 1 : undefined) /* the count the wait had, as on the site, where it stays until the sprite has left */}
                  sign={screen.sign}
                  sprites={screen.sprites?.(sample)}
                  mainKey={mainKey}
                  groups={screen.groups}
                  creatures={creatures}
                  arranged={screen.arranged}
                  onNew={() => show(typeof screen.account === "object" ? "bought" : "empty")}
                  forSale={!screen.unsold}
                  buying={buying}
                  checkout={buying ? screen.checkout : undefined}
                  onBuying={setBuying}
                  onPack={() => {}}
                  onPhoto={(file) => {
                    if (!file.type.startsWith("image/")) return show("not-a-photo"); // as on the live page, where the photo leaves and a message says why
                    if (own) URL.revokeObjectURL(own);
                    setOwn(URL.createObjectURL(file)); // stays in the browser
                    show(typeof screen.account === "object" ? "member-chosen" : "chosen");
                  }}
                  onMake={() => play(screen.next)}
                />
              )}
            </Tuning>
          </div>
        </div>
      </div>
      {bare ? null : (
        <aside className={styles.tools} aria-label="Controls">
          <div className={styles.bar}>
            <select aria-label="State" value={screen.id} onChange={(event) => choose(event.target.value)}>
              {GROUPS.map((group) => (
                <optgroup key={group.name} label={group.name}>
                  {group.screens.map((one) => (
                    <option key={one.id} value={one.id} data-sprite={WITH_SPRITE.has(one)}>
                      {one.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button type="button" onClick={() => (arrives ? setAgain(again + 1) : mainKey.current && !screen.id.startsWith("empty") ? mainKey.current.click() : play())}>
              {arrives ? "Replay" : "Play"}
            </button>
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Hide" : "Tune"}
            </button>
          </div>
          {open ? (
            <div className={styles.panel}>
              <label className={styles.slider} data-changed={speed !== 100}>
                <span>Animation speed</span>
                <b>{speed}%</b>
                <input type="range" aria-label="Animation speed" aria-valuetext={`${speed} %`} min={10} max={200} step={10} value={speed} onChange={(event) => (setSpeed(event.target.valueAsNumber / 100), setSpeedShown(event.target.valueAsNumber))} />
              </label>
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
              <Choice name="Theme" value={values.theme} options={{ auto: "auto", light: "light", dark: "dark" }} onChange={(theme) => change({ theme } as Partial<Values>)} />
              <Choice name="Width" value={values.width} options={{ full: "full", "320": "320", "390": "390", "768": "768" }} onChange={(width) => change({ width } as Partial<Values>)} />
              <Choice name="Sprite" value={values.sprite} options={{ "one person": "person", wide: "wide", square: "square", tall: "tall", "large wide": "large-wide", "large square": "large-square", "large tall": "large-tall", "large upright": "large-upright" }} onChange={(sprite) => change({ sprite } as Partial<Values>)} />
              {SECTIONS.map((section) => (
                <details key={section.name} open={(arrives === "arrive" ? [ARRIVES] : arrives ? [JIGGLES, HEADER] : ["Photo and sprite"]).includes(section.name)}>
                  <summary>{section.name}</summary>
                  {section.rows.map((row) => {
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
            </div>
          ) : null}
        </aside>
      )}
    </div>
  );
}

/** Like the site's large file: 1024 pixels, clear around the sprite, and each of the sprite's pixels as large as fits, 12 for one person's. */
async function enlarge(sprite: string): Promise<string | undefined> {
  const picture = await load(sprite);
  const context = Object.assign(document.createElement("canvas"), { width: 1024, height: 1024 }).getContext("2d");
  if (!picture || !context) return;
  context.imageSmoothingEnabled = false;
  const { naturalWidth, naturalHeight } = picture;
  const times = Math.floor(1024 / Math.max(naturalWidth, naturalHeight));
  const [width, height] = [naturalWidth * times, naturalHeight * times];
  context.drawImage(picture, (1024 - width) / 2, (1024 - height) / 2, width, height);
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

/** Whether a state shows the pack keys as it opens. */
function opens(id: string) {
  const screen = SCREENS.find((one) => one.id === id);
  return screen && "state" in screen && screen.buying;
}

function address(id: string, values: Values, bare: boolean, arrives?: "arrive" | "jiggle"): string {
  const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== START[key as keyof Values]));
  const query = new URLSearchParams({ state: arrives === "arrive" ? "waiting" : arrives ? "done" : id });
  if (arrives) query.set(arrives, "");
  if (Object.keys(changed).length) query.set("look", JSON.stringify(changed));
  if (bare) query.set("bare", "");
  return `/screens?${query}`;
}

/** Only values this page has, so a link from an older version still opens. */
function read(look: string | null): Values {
  try {
    const saved = Object.entries(JSON.parse(look ?? "{}") as Partial<Values>);
    return { ...START, ...Object.fromEntries(saved.filter(([key, value]) => key in START && typeof value === typeof START[key as keyof Values])) };
  } catch {
    return START;
  }
}
