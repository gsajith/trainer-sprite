"use client";

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { LOOK } from "@/lib/look";
import { type Creature, type CreatureSource, listCreatures, pictureOf } from "@/lib/creatures";
import type { Pair } from "@/lib/pairs";
import type { SpinPairs, Whole } from "@/lib/spin-pairs";
import { type Size, sized, spriteSize } from "@/lib/sprite-size";
import { Edge } from "../../lineup/edge";
import { load } from "../../lineup/figure";
import { Tuning, useLook } from "../../lineup/lineup";
import { Chosen } from "../../machine/chosen";
import { asSticker, boxOf, Entrance, photoAt, type Start } from "../../machine/entrance";
import { EXAMPLES } from "../../machine/input";
import { Cabinet, Machine } from "../../machine/machine";
import machine from "../../machine/machine.module.css";
import { Output } from "../../machine/output";
import { paint } from "../../machine/paint";
import { type Picture, readCreature, readPixels } from "../../machine/picture";
import { isStill } from "../../machine/reshape";
import { Slot } from "../../machine/slot";
import tools from "../tuner.module.css";
import simple from "./demo.module.css";
import { BUDDY, byHand, LANDS, playEdits } from "./demo";
import { distance, position, type Ride, type Settle, stillAt } from "./reel";
import { SceneRow } from "./scene-row";
import { soften } from "./soft";
import styles from "./spin.module.css";

/** Everything on a control, with the values Gautham chose for the video. Times are in milliseconds. */
const START = { speed: 8, run: 1350, gap: 300, last: 700, apart: 70, faces: 6, depth: 50, shade: 60, space: 16, settle: "bounce" as Settle, settleTime: 430, settleSize: 20, blur: 6, hold: 3900, stand: 1400, night: false };
type Values = typeof START;
type Row = { key: { [K in keyof Values]: Values[K] extends number ? K : never }[keyof Values]; name: string; min: number; max: number; step: number; unit: string };

const SPINNING: Row[] = [
  { key: "speed", name: "Spin speed", min: 3, max: 30, step: 1, unit: " photos/s" },
  { key: "run", name: "The first reel runs", min: 400, max: 5000, step: 50, unit: " ms" },
  { key: "gap", name: "Then one stops every", min: 0, max: 1500, step: 25, unit: " ms" },
  { key: "last", name: "The last one takes longer by", min: 0, max: 3000, step: 50, unit: " ms" },
  { key: "apart", name: "They start apart by", min: 0, max: 400, step: 10, unit: " ms" },
  { key: "blur", name: "Blur at full speed", min: 0, max: 20, step: 1, unit: " px" },
];
const WHEEL: Row[] = [
  { key: "faces", name: "Faces on a wheel", min: 6, max: 16, step: 1, unit: "" },
  { key: "depth", name: "Perspective", min: 0, max: 160, step: 5, unit: "%" },
  { key: "shade", name: "A face turned away darkens by", min: 0, max: 100, step: 5, unit: "%" },
  { key: "space", name: "Space between photos", min: 0, max: 42, step: 2, unit: " px" },
];
const SETTLES: Record<Settle, string> = { bounce: "Bounce past", clunk: "Hard stop", glide: "Slow down" };

/** The part that is drawn, in the page's own pixels: 4 by 5, like the video, and just wide enough for the wide machine with its four slots. */
const FRAME = { width: 768, height: 960 };
/** How tall a photo is, in the page's own pixels. */
const PHOTO = 246;
/** How long the photo stands there before the key is pressed, and from there until the reels start, when the coin is in. */
const LOOKS = 1100;
const COIN = 720;

/** How long the other slots and the keys take to go before the sprite moves on. */
const LEAVE = 260;

type Part = "empty" | "photo" | "coin" | "landed" | "leaves" | "moved";
type Tile = { pair: Pair; size: Size; low?: boolean; standIn?: number };

const example = ({ name, low, width, height }: (typeof EXAMPLES)[number]): Tile => ({ pair: { photo: `/examples/${name}/photo.jpg`, sprite: `/examples/${name}/sprite.png` }, size: { width, height }, low });
/** The public examples, each with the reels' own crop where there is one, and then the others. */
const passersBy = (passing: SpinPairs["passing"]): Tile[] => [
  ...EXAMPLES.map((one) => {
    const crop = passing.find(({ name }) => name === one.name);
    return crop ? { ...example(one), pair: crop } : example(one);
  }),
  ...passing.filter(({ name }) => !EXAMPLES.some((one) => one.name === name)).map(own),
];
const own = (pair: Pair): Tile => ({ pair, size: spriteSize(pair.sprite) });

/** The input screen with the visitor's place on the far right. The coin sets all four slots spinning, for the launch video. With `take` in the address the winning sprite then moves on to the finished screen, all in one take. */
export function SpinScreen({ landings, passing, problems, creatures, query }: SpinPairs & { creatures?: CreatureSource; query: Record<string, string | string[] | undefined> }) {
  const [values, setValues] = useState(() => read(query));
  const [round, setRound] = useState(0);
  const [part, setPart] = useState<Part>("empty");
  const [view, setView] = useState<{ scale: number; dot: number }>();
  const [copied, setCopied] = useState(false);
  const [start, setStart] = useState<Start>();
  const [buddy, setBuddy] = useState<Creature>();
  const [lost, setLost] = useState<string>();
  const [marks, setMarks] = useState(false);
  const drawn = useRef<Picture>(undefined);
  const bare = "bare" in query;
  const take = "take" in query;
  const demo = take && "demo" in query;
  const began = useRef(0);
  const reels = useRef<(HTMLDivElement | null)[]>([]);
  const key = useRef<HTMLButtonElement>(null);
  /** Where the next round starts: with the coin after a change to a value, so that nobody waits for the photo each time. */
  const from = useRef(0);
  /** What the blurred copies were last drawn for. */
  const softened = useRef("");

  const pool = passersBy(passing);
  const whole = landings[3]?.whole;
  /** Read before the move, so that neither is missing as it starts. */
  const wholePhoto = useRef<HTMLImageElement>(undefined);
  const image = useRef<HTMLCanvasElement>(undefined);
  const last = landings.map((pair, i): Tile => (pair ? own(pair) : { ...pool[0], standIn: i + 1 }));

  const replay = useCallback((at = 0) => {
    from.current = at;
    setPart("empty");
    setRound((now) => now + 1);
  }, []);

  useEffect(() => {
    if (take && whole) load(whole.photo).then((picture) => (wholePhoto.current = picture ?? undefined));
  }, [take, whole]);
  const lead = landings[3]?.sprite;
  useEffect(() => {
    if (take && lead) readPixels(lead).then((read) => (image.current = read && paint(document.createElement("canvas"), asSticker(read))));
  }, [take, lead]);
  const named = take && query.creature ? String(query.creature) : undefined;
  useEffect(() => {
    if (!named || !creatures) return;
    listCreatures(creatures).then(
      (all) => {
        const found = all.find(({ name }) => name === named.replaceAll("-", " ")); // as the list has it
        if (!found) return setLost(`There is no creature named ${named}`);
        setBuddy(found);
        readCreature(pictureOf(creatures, found)); // so that the browser has its picture by the time of the move
      },
      () => setLost("The creatures didn't load"),
    );
  }, [named, creatures]);

  useEffect(() => {
    const fit = () => {
      const [width, height] = [innerWidth - (bare || innerWidth < 960 ? 0 : 336), innerHeight * (bare || innerWidth >= 960 ? 1 : 0.6)];
      const scale = Math.min(width / FRAME.width, height / FRAME.height);
      setView({ scale, dot: 1 / (scale * devicePixelRatio) });
    };
    const again = () => {
      fit();
      replay(); // the blurred copies are drawn anew, so the round starts over
    };
    fit();
    addEventListener("resize", again);
    return () => removeEventListener("resize", again);
  }, [bare, replay]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.repeat) return;
      const name = event.key.toLowerCase();
      if (name === "r") return replay();
      if (document.querySelector("[data-finished]")) byHand(name);
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [replay]);

  useEffect(() => {
    const rides = ridesOf(values);
    const press = values.hold + LOOKS;
    const start = press + COIN;
    const still = isStill();
    let frame = 0;
    let gone = false;
    let now: Part = "empty";
    const enter = (next: Part) => {
      if (next === now) return;
      now = next;
      setPart(next);
      if (next === "coin" && !still) key.current?.animate({ transform: ["none", "translateY(6px)", "none"] }, 220);
      if (next === "leaves" && !still) leave(reels.current[3]!);
    };
    const draw = (time: number) => {
      const landed = time >= start + (still ? 0 : Math.max(...rides.map((ride, i) => i * values.apart + ride.run)));
      const stands = start + (still ? 0 : Math.max(...rides.map((ride, i) => i * values.apart + stillAt(ride))));
      const leaves = stands + values.stand;
      if (take && time >= leaves + LEAVE) {
        drawn.current = undefined; // can still be the one of the round before
        setStart({ ...winner(reels.current[3]!, wholePhoto.current && whole && { ...whole, picture: wholePhoto.current }), image: image.current });
        enter("moved");
        return false;
      }
      enter(take && time >= leaves ? "leaves" : landed ? "landed" : time >= press ? "coin" : time >= values.hold ? "photo" : "empty");
      reels.current.forEach((reel, i) => {
        if (!reel) return;
        const since = time - start - i * values.apart;
        const end = distance(rides[i]);
        const at = still ? (time >= start ? end : 0) : position(since, rides[i]);
        const speed = still ? 0 : Math.abs(at - position(since - 16, rides[i])) / 16;
        place(reel, i, at, end, Math.min((speed * 1000) / values.speed, 1), values);
      });
      return take || time < stands;
    };
    draw(0);
    const tiles = reels.current.flatMap((reel) => [...(reel?.children ?? [])] as HTMLElement[]);
    ready(tiles).then(() => {
      if (gone) return;
      const look = `${values.blur} ${view?.dot}`;
      if (values.blur && softened.current !== look) soften(tiles, values.blur);
      softened.current = look;
      began.current = performance.now() - (from.current ? press : 0);
      const go = () => {
        if (draw(performance.now() - began.current)) frame = requestAnimationFrame(go);
      };
      go();
    });
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, [round, values, view, take, whole]);

  const moved = part === "moved";
  useEffect(() => {
    if (moved && demo) return playEdits(began.current, drawn, setMarks);
  }, [moved, demo]);

  /** A new value plays the coin and the spin again, and the address keeps it. */
  function change(next: Partial<Values>) {
    const all = { ...values, ...next };
    setValues(all);
    history.replaceState(null, "", address(all, false, query));
    replay(1);
  }
  async function copy() {
    await navigator.clipboard.writeText(new URL(address(values, true, query), location.href).href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const rides = ridesOf(values);
  const slider = (row: Row) => (
    <label key={row.key} className={tools.slider} data-changed={values[row.key] !== START[row.key]}>
      <span>{row.name}</span>
      <b>
        {values[row.key]}
        {row.unit}
      </b>
      <input type="range" aria-label={row.name} min={row.min} max={row.max} step={row.step} value={values[row.key]} onChange={(event) => change({ [row.key]: event.target.valueAsNumber })} />
    </label>
  );
  const drawing = part === "coin";
  const noBuddy = named && (creatures ? lost : "CREATURE_SOURCE isn't set");
  const wrong = noBuddy ? [...problems, noBuddy] : problems;
  return (
    <div className={styles.page} data-bare={bare} style={{ colorScheme: values.night ? "dark" : "light" }}>
      {bare ? <style>{"nextjs-portal { display: none }"}</style> : null}
      <div className={styles.window}>
        <div className={demo ? `${styles.frame} ${simple.demo}` : styles.frame} hidden={!view} style={view && ({ "--scale": view.scale, "--dot": `${view.dot}px` } as CSSProperties)}>
          <Tuning value={{ look: LOOK, night: values.night }}>
            <Machine face={part === "moved" ? "output" : "input"} stage={part === "moved" ? "arrive" : undefined} roomy>
              {part === "moved" ? (
                <>
                  <Output stage="arrive" photo={whole?.photo ?? last[3].pair.photo} sprite={last[3].pair.sprite} run="" onNew={demo ? undefined : () => replay()} creatures={buddy && creatures} arranged={{ buddies: buddy ? [buddy] : [], moved: { ...(demo && { 0: LANDS }), ...(buddy && { 1: BUDDY }) }, leads: true }} marks={demo ? marks : undefined} sceneRow={demo ? SceneRow : undefined} drawnRef={drawn}>
                    {bare ? <></> : undefined /* no link to the sprite's page in the video */}
                  </Output>
                  <Entrance stage="arrive" sprite={last[3].pair.sprite} drawnRef={drawn} from={start} />
                </>
              ) : (
                <Cabinet
                  screen={
                    <div data-screen className={`${machine.screen} ${machine.row}`}>
                      {last.map((landing, i) => (
                        <div key={i} ref={(reel) => void (reels.current[i] = reel)} className={styles.reel}>
                          {i < 3 ? <Photo tile={pool[i + 1]} /> : <Yours photo={landing.pair.photo} shows={part !== "empty"} />}
                          <Photo tile={landing} wins={i === 3 && (part === "landed" || part === "leaves")} />
                          {pool.map((tile) => (
                            <Photo key={tile.pair.photo} tile={tile} />
                          ))}
                        </div>
                      ))}
                    </div>
                  }
                  keys={
                    <div className={`${machine.keys} ${machine.makes}`}>
                      <button ref={key} type="button" className={machine.key} aria-disabled={drawing} onClick={() => replay()}>
                        {drawing ? "Making..." : part === "empty" ? "Choose a photo" : "Make my sprite"}
                        {part === "photo" || part === "landed" || part === "leaves" ? <small>Costs 1 coin</small> : null}
                      </button>
                      <Slot key={round} left={3} spending={drawing || part === "landed" || part === "leaves"} look={LOOK} />
                    </div>
                  }
                />
              )}
            </Machine>
          </Tuning>
        </div>
      </div>
      {bare ? null : (
        <aside className={`${tools.tools} ${styles.tools}`} aria-label="Controls">
          <div className={tools.bar}>
            <button type="button" className={styles.replay} onClick={() => replay()}>
              Replay (R)
            </button>
            <button type="button" onClick={() => change(START)}>
              Reset
            </button>
          </div>
          <button type="button" onClick={copy}>
            {copied ? "Copied" : "Copy link for recording"}
          </button>
          <div>{SPINNING.map(slider)}</div>
          <div>{WHEEL.map(slider)}</div>
          <p className={styles.stops}>
            Stops at {rides.map((ride, i) => ((i * values.apart + ride.run) / 1000).toFixed(2)).join(", ")} s
          </p>
          <div className={tools.choice} role="group" aria-label="A reel settles" data-changed={values.settle !== START.settle}>
            <span>A reel settles</span>
            <div>
              {(Object.keys(SETTLES) as Settle[]).map((settle) => (
                <button key={settle} type="button" aria-pressed={values.settle === settle} onClick={() => change({ settle })}>
                  {SETTLES[settle]}
                </button>
              ))}
            </div>
          </div>
          {slider({ key: "settleTime", name: values.settle === "glide" ? "Slows down over" : "Settles in", min: 50, max: 1500, step: 10, unit: " ms" })}
          {values.settle === "glide" ? null : slider({ key: "settleSize", name: values.settle === "bounce" ? "Goes past by" : "Jumps back by", min: 0, max: 60, step: 1, unit: "% of a photo" })}
          {take ? slider({ key: "stand", name: "Stands before it moves on", min: 0, max: 5000, step: 50, unit: " ms" }) : null}
          {slider({ key: "hold", name: "Stands still before the photo", min: 0, max: 5000, step: 100, unit: " ms" })}
          <label className={tools.flag}>
            Night
            <input type="checkbox" checked={values.night} onChange={(event) => change({ night: event.target.checked })} />
          </label>
          {wrong.length ? (
            <ul className={styles.problems}>
              {wrong.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </aside>
      )}
    </div>
  );
}

/** The other slots and the keys go, and the winner stays. */
function leave(reel: HTMLElement) {
  const how = { duration: LEAVE, easing: "ease-in", fill: "forwards" } as const;
  for (const other of reel.parentElement!.children) if (other !== reel) other.animate({ opacity: [1, 0], transform: ["none", "scale(0.92)"] }, how);
  for (const key of document.querySelectorAll(`.${machine.keys} > *`)) key.animate({ transform: ["none", "rotateX(90deg)"] }, how);
}

/** Where the winner's sprite and photo stand. The finished screen's sticker has three of the sprite's pixels more on every side, for its outline and shadow. */
function winner(reel: HTMLElement, whole?: Whole & { picture: HTMLImageElement }): Start {
  const pictures = [...reel.children[1].querySelectorAll("img")];
  const [photo, sprite] = [pictures[0], pictures.at(-1)!]; // the outline is between them
  const { x, y, width, height } = boxOf(sprite);
  const room = (3 * width) / sprite.naturalWidth;
  const seen = photoAt(photo);
  if (whole) {
    // The slot shows a close crop, and the whole photo lies under it so that the two match.
    const wide = seen.whole.width / whole.width;
    const high = (wide * whole.picture.naturalHeight) / whole.picture.naturalWidth;
    Object.assign(seen, { photo: whole.picture, whole: { x: seen.whole.x - whole.left * wide, y: seen.whole.y - whole.top * high, width: wide, height: high } });
  }
  return { ...seen, sprite: { x: x - room, y: y - room, width: width + 2 * room, height: height + 2 * room }, line: "rgb(255 255 255 / 0.24)" };
}

/** Once every sticker has its white edge, which is drawn after the first render, and every picture can be shown. */
async function ready(tiles: HTMLElement[]) {
  const until = performance.now() + 3000;
  while (tiles.some((tile) => tile.querySelector("[data-sticker]")?.querySelectorAll("img").length === 1) && performance.now() < until) await new Promise((next) => setTimeout(next, 50));
  await Promise.all(tiles.flatMap((tile) => [...tile.querySelectorAll("img")]).map((picture) => picture.decode().catch(() => {})));
}

/** An example's photo with its sprite, as on the live row. */
function Photo({ tile: { pair, size, low, standIn }, wins }: { tile: Tile; wins?: boolean }) {
  const { look, colors } = useLook();
  return (
    <div className={`${machine.frame} ${styles.tile}`} data-example data-wins={wins}>
      {/* eslint-disable-next-line @next/next/no-img-element -- an example in its final size */}
      <img src={pair.photo} alt="" className={machine.photo} />
      <span className={`${machine.sticker} ${styles.sticker}`} data-sticker data-low={low} style={sized(size)}>
        <Edge sprite={pair.sprite} look={look} color={colors.lit} />
        {/* eslint-disable-next-line @next/next/no-img-element -- a sprite is too small to optimize */}
        <img src={pair.sprite} alt="" />
      </span>
      {standIn ? <span className={styles.standIn}>Placeholder {standIn}</span> : null}
      <canvas data-soft className={styles.soft} />
    </div>
  );
}

/** The visitor's place, and the photo once it `shows`. */
function Yours({ photo, shows }: { photo: string; shows: boolean }) {
  return (
    <div className={`${machine.frame} ${styles.tile}`}>
      {shows ? (
        <Chosen photo={photo} />
      ) : (
        <>
          <span className={machine.plus} aria-hidden="true">
            +
          </span>
          Yours
          {/* For the blurred copy, which is drawn before the photo shows. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- as in chosen.tsx */}
          <img src={photo} alt="" className={`${machine.photo} ${styles.unseen}`} />
        </>
      )}
      <canvas data-soft className={styles.soft} />
    </div>
  );
}

const ridesOf = ({ speed, run, gap, last, apart, settle, settleTime, settleSize }: Values) =>
  [0, 1, 2, 3].map((i): Ride => ({ speed, run: Math.max(run + i * (gap - apart) + (i === 3 ? last : 0), 100), settle, settleTime, settleSize }));

/**
 * Turns the reel, a wheel with one photo on each of its flat faces, seen from the front. The photo at `at` faces the viewer, the next one comes over the top.
 * The reel's children are the photo it starts with, the one it stops on, and those that pass by. A face takes its next photo while it is round the back, so there can be more photos than faces.
 */
function place(reel: HTMLElement, i: number, at: number, end: number, speed: number, { blur, faces, depth, shade, space }: Values) {
  const [start, landing, ...pool] = reel.children as unknown as HTMLElement[];
  const step = 360 / faces;
  const radius = (PHOTO + space) / 2 / Math.tan(Math.PI / faces);
  const first = Math.floor(at) - 1;
  const shown = new Map<HTMLElement, number>();
  for (let n = first; n <= first + 3; n++) shown.set(n === 0 ? start : n === end ? landing : pool[(n + 3 + 2 * i) % pool.length], n);
  for (const tile of [start, landing, ...pool]) {
    const n = shown.get(tile);
    const away = n === undefined ? Infinity : Math.abs(n - at);
    if (away * step >= 90) {
      tile.style.transform = "translateY(-600px)"; // out of sight but still drawn, so that its picture is ready when it comes
      continue;
    }
    // Each face has its own perspective, from the same point, because browsers differ in how they sort a shared 3D scene.
    const eye = depth ? `perspective(${Math.round(24000 / depth)}px) ` : "";
    tile.style.transform = away === 0 ? "" : `${eye}translateZ(${-radius}px) rotateX(${(n! - at) * step}deg) translateZ(${radius}px)`;
    tile.style.zIndex = away < 0.5 ? "1" : "0";
    // The screen behind is dark, so a face that fades gets darker.
    tile.style.opacity = String(1 - (shade / 100) * Math.min(away, 1) ** 1.5);
    const soft = blur ? speed : 0;
    for (const part of tile.children as unknown as HTMLElement[]) part.style.opacity = String(Math.min(part.matches("[data-soft]") ? 2 * soft : 2 - 2 * soft, 1));
  }
}

function address(values: Values, bare: boolean, { set, take, demo, creature }: Record<string, string | string[] | undefined>) {
  const query = new URLSearchParams({ state: "spin", ...(set && { set: String(set) }) });
  for (const [key, value] of Object.entries(values)) if (value !== START[key as keyof Values]) query.set(key, String(value));
  if (take !== undefined) query.set("take", "");
  if (demo !== undefined) query.set("demo", "");
  if (creature) query.set("creature", String(creature));
  if (bare) query.set("bare", "");
  return `/screens?${query}`;
}

function read(query: Record<string, string | string[] | undefined>): Values {
  const numbers = Object.entries(START).filter(([key, value]) => typeof value === "number" && query[key] && Number.isFinite(Number(query[key])));
  return {
    ...START,
    ...Object.fromEntries(numbers.map(([key]) => [key, Math.max(Number(query[key]), 0)])),
    ...(Object.keys(SETTLES).includes(String(query.settle)) && { settle: query.settle as Settle }),
    night: query.night === "true",
  };
}
