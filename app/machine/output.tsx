"use client";

import Link from "next/link";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Creature, CreatureSource } from "@/lib/creatures";
import type { Box } from "@/lib/jev";
import { cutClose, firstPlace, least, MOST_ZOOM, nearest, photoBox, type PhotoPlace, pictureSize, type PictureShape, placeBeside, placePhoto, placeSprite, sizeOnPhoto, spriteBox, type SpritePlace, WHOLE, TIMES } from "@/lib/scene";
import { type Size, spriteSize } from "@/lib/sprite-size";
import { mirror, pieces, type Pixels, SAVED, sticker } from "@/lib/sticker";
import { useLook } from "../lineup/lineup";
import page from "../lineup/lineup.module.css";
import { COLORS, loadScenery, type Scenery, sceneryPixels } from "./backdrops";
import { Buddy, useCreature } from "./buddy";
import { Icon } from "./icons";
import { Cabinet, type Sign } from "./machine";
import machine from "./machine.module.css";
import type { Stage } from "./move";
import styles from "./output.module.css";
import { type Behind, bounds, drawPicture, type Picture, type Placed, pngPicture, readPhoto, readPixels, vectorPicture } from "./picture";
import { usePinch } from "./pinch";
import { SHARING_FAILED, useSaving } from "./saving";

const STROKES = [0, 1, 2, 3];
/** Whether one pixel of the buddy always is as large as one of the sprite, so that a change of size is for both. */
const SAME_PIXELS = false;

type Backdrop = "photo" | Scenery | "color" | "clear";
const ORDER: Backdrop[] = ["photo", "meadow", "night", "color", "clear"];
/** For a screen reader. The eye sees the picture. */
const NAMES: Record<Backdrop, string> = { photo: "Your photo", meadow: "Meadow", night: "Meadow at night", color: "Plain color", clear: "Transparent" };

/** The keys' icons have the same names. */
const SHAPES: Record<PictureShape, string> = { tall: "Tall picture", square: "Square picture", wide: "Wide picture", photo: "Picture in the photo's shape" };

type Point = { x: number; y: number };
/** What stands on the picture and can be moved. */
type Figure = "sprite" | "buddy";
/** For /screens: a buddy that is there from the start, and where the two stand. */
export type Arranged = { buddy: Creature; moved: Partial<Record<Figure, SpritePlace>>; lean?: boolean };
type Props = {
  sign?: Sign;
  stage?: Stage;
  /** Gone after a reload, because the site never stores it. */
  photo?: string;
  /** Where in the photo the person is, so that they show and the sprite stands beside them. */
  person?: Box;
  sprite: string;
  /** Its run, for the link to its page. */
  run: string;
  /** It was drawn before, so this press made nothing new. */
  saved?: boolean;
  mainKey?: RefObject<HTMLAnchorElement | null>;
  /** Without it the machine has no "New photo" key. */
  onNew?: () => void;
  /** Where buddies come from. Without it there are none. */
  creatures?: CreatureSource;
  arranged?: Arranged;
  /** For /screens: the share key copies, even where the device can share. */
  copies?: boolean;
  /** For /screens: the sprite, the photo and the scenery never arrive. */
  held?: boolean;
  /** What stands below the machine in place of the way to the sprite's page. */
  children?: ReactNode;
};

/** The machine with a finished sprite: a picture of it on a scene, everything that changes the picture, and the files. All of it happens in the browser, and no photo is sent anywhere. */
export function Output({ sign, stage, photo, person, sprite, run, saved, mainKey, onNew, creatures, arranged, copies, held: holdsBack, children }: Props) {
  const { swap } = useLook().look;
  const lean = arranged?.lean; // DRAFT: the editor with less on it, beside the one of today
  const [shape, setShape] = useState<PictureShape>("tall");
  const [stroke, setStroke] = useState(1);
  const [shadow, setShadow] = useState(true);
  const [turned, setTurned] = useState({ sprite: false, buddy: false, behind: false });
  const [chosen, setBackdrop] = useState<Backdrop>();
  const [color, setColor] = useState(COLORS[0]);
  const [missing, setMissing] = useState<(Backdrop | "sprite")[]>([]); // what didn't load
  const [taken, setTaken] = useState<HTMLCanvasElement>(); // the photo, once it is read
  const [photoMoved, setPhotoMoved] = useState<PhotoPlace>();
  const [moved, setMoved] = useState<Partial<Record<Figure, SpritePlace>>>(arranged?.moved ?? {});
  const [matched, setMatched] = useState<number>(); // the sprite's size when a buddy was picked, which the buddy starts with
  const [marked, setMarked] = useState(true); // whether the one in front has corners around it, until a press beside both
  const [buddy, setBuddy] = useState<Creature | undefined>(arranged?.buddy);
  const [front, setFront] = useState<Figure>(arranged ? "buddy" : "sprite"); // the last one touched is in front, and is the one that the keys change
  const [pixels, setPixels] = useState<Pixels>();
  const [scenery, setScenery] = useState<Awaited<ReturnType<typeof loadScenery>>>();
  const [shown, setShown] = useState<Size>(); // how many of the window's pixels the picture takes
  const [files, setFiles] = useState<{ png: File; pngUrl: string; svgUrl?: string }>();
  const { shared, save, share } = useSaving(copies);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, Point>());
  const held = useRef<Figure | "photo">(undefined); // what the fingers or a pinch have hold of
  const busy = useRef(stage === "arrive" ? swap / 2 : 0); // making the files would make the first flip stutter

  const hasPhoto = !!photo && !missing.includes("photo");
  const stops = ORDER.filter((one) => (one === "photo" ? hasPhoto : !missing.includes(one)));
  const backdrop = chosen && stops.includes(chosen) ? chosen : stops[0];
  const [onPhoto, alone] = [backdrop === "photo", backdrop === "clear"];
  const behindPhoto = onPhoto ? taken : undefined;
  const creature = useCreature(creatures, buddy);
  const made = useSticker(pixels, turned.sprite, stroke, shadow);
  const madeBuddy = useSticker(buddy && creature.pixels, turned.buddy, stroke, shadow);
  const both = !!made && !!madeBuddy;
  const picked: Figure = both ? front : "sprite";
  const figures = { sprite: made ? bounds(made.whole) : spriteSize(sprite), buddy: madeBuddy ? bounds(madeBuddy.whole) : { width: 1, height: 1 } };
  // Everything is placed as on a picture of this size, so that nothing moves from one scene to the next.
  const whole = pictureSize(shape, taken);
  const middle = person && { x: (person.left + person.right) / 2, y: (person.top + person.bottom) / 2 };
  const firstPhoto = middle ? { ...middle, zoom: 1 } : WHOLE;
  const photoPlace = photoMoved ?? firstPhoto;

  const placed = taken && photoBox(firstPhoto, taken, whole);
  const across = placed && middle ? (placed.x + middle.x * placed.width) / whole.width : 0.5;
  const firstSprite = firstPlace(figures.sprite, whole, hasPhoto ? (turned.behind ? 1 - across : across) : undefined);
  const low = Math.min(least(figures.sprite, whole), both ? least(figures.buddy, whole) : TIMES.least); // the same for both, so that they can be made equal
  const below = TIMES.least - TIMES.step; // where the slider has the size of a group that is too large at the first step
  const first = { sprite: firstSprite, buddy: placeBeside({ ...firstSprite, times: matched ?? firstSprite.times }, figures.buddy, whole) };
  /** Sizes go in steps, so that two are easy to make equal. What is kept is the size in between, or a slow pinch would never reach the next step. */
  const stand = (one: Figure) => {
    if (!moved[one]) return first[one];
    const at = placeSprite(moved[one], whole, {}, low);
    return { ...at, times: nearest(at.times, low) };
  };
  const { width, height } = whole;
  const size = useMemo(() => ({ width, height }), [width, height]);
  const places = { sprite: stand("sprite"), buddy: stand("buddy") };
  // With nothing behind them, the file is the stickers alone, cut close.
  const cut = !alone || !made ? undefined : both ? cutClose([{ place: places.sprite, figure: figures.sprite }, { place: places.buddy, figure: figures.buddy }], whole, SAVED) : onlySticker(made.whole);
  const saves = cut?.size ?? (behindPhoto ? sizeOnPhoto(shape, behindPhoto) : size); // what the file has, which a small photo keeps smaller

  /** What is chosen but not loaded yet is "waiting". Nothing at all is the transparent scene alone, or a file made too early would be clear. */
  const behind = useMemo<Behind | "waiting">(() => {
    if (backdrop === "clear") return;
    if (backdrop === "color") return { color };
    if (backdrop === "photo") return behindPhoto ? { photo: behindPhoto, place: photoPlace } : "waiting";
    const drawn = scenery?.[backdrop];
    return drawn ? { pixels: sceneryPixels(drawn, size), unit: drawn.unit } : "waiting";
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the place by its values, because it can be a new one each time
  }, [backdrop, color, behindPhoto, photoPlace.x, photoPlace.y, photoPlace.zoom, scenery, size]);

  useEffect(() => {
    if (holdsBack) return;
    let gone = false;
    loadScenery().then((all) => {
      if (gone) return;
      setScenery(all);
      setMissing((old) => [...old, ...(["meadow", "night"] as const).filter((one) => !all[one])]);
    });
    return () => {
      gone = true;
    };
  }, [holdsBack]);

  useEffect(() => {
    if (holdsBack) return;
    let gone = false;
    readPixels(sprite).then((read) => gone || (read ? setPixels(read) : setMissing((old) => [...old, "sprite"])));
    return () => {
      gone = true;
    };
  }, [sprite, holdsBack]);

  useEffect(() => {
    if (!photo || holdsBack) return;
    let gone = false;
    readPhoto(photo).then((read) => gone || (read ? setTaken(read) : setMissing((old) => [...old, "photo"])));
    return () => {
      gone = true;
    };
  }, [photo, holdsBack]);

  useEffect(() => {
    const watch = new ResizeObserver(([{ contentRect }]) => setShown({ width: Math.round(contentRect.width * devicePixelRatio), height: Math.round(contentRect.height * devicePixelRatio) }));
    watch.observe(canvas.current!);
    return () => watch.disconnect();
  }, []);

  // The files are ready before a press, because a browser only opens its share sheet or the clipboard right after one. They wait until the hand rests.
  const own = usePlaced(made, places.sprite);
  const others = usePlaced(madeBuddy, places.buddy);
  const picture = useMemo<Picture | undefined>(
    () => own && { size, behind: behind === "waiting" ? undefined : behind, turned: turned.behind, stickers: !others ? [own] : picked === "buddy" ? [own, others] : [others, own] },
    [own, others, picked, size, behind, turned.behind],
  );
  const cutOwn = usePlaced(made, cut?.places[0] ?? places.sprite);
  const cutOthers = usePlaced(madeBuddy, cut?.places[1] ?? places.buddy);
  const filed = useMemo<Picture | undefined>(
    () => (!alone ? picture : cutOwn && { size: { width: saves.width, height: saves.height }, behind: undefined, turned: false, stickers: !cutOthers ? [cutOwn] : picked === "buddy" ? [cutOwn, cutOthers] : [cutOthers, cutOwn] }),
    [alone, picture, cutOwn, cutOthers, picked, saves.width, saves.height],
  );
  useEffect(() => {
    if (picture && shown?.width) drawPicture(canvas.current!, picture, shown, both && marked ? picture.stickers[1] : undefined);
  }, [picture, shown, both, marked]);
  const buddyComes = !!buddy && !madeBuddy && !creature.failed;
  useEffect(() => {
    if (!filed || behind === "waiting" || buddyComes) return;
    let gone = false;
    const urls: string[] = [];
    const address = (blob: Blob) => (urls.push(URL.createObjectURL(blob)), urls.at(-1)!);
    const timer = setTimeout(async () => {
      const file = await pngPicture(filed, { width: saves.width, height: saves.height });
      if (gone) return;
      const png = new File([file], "spritebooth.png", { type: "image/png" });
      const drawing = vectorPicture(filed);
      setFiles({ png, pngUrl: address(png), svgUrl: drawing && address(new Blob([drawing], { type: "image/svg+xml" })) });
    }, busy.current + 200);
    busy.current = 0;
    return () => {
      gone = true;
      clearTimeout(timer);
      setFiles(undefined);
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [filed, behind, buddyComes, saves.width, saves.height]);

  const step = (by: number) => setBackdrop(stops[(stops.indexOf(backdrop) + by + stops.length) % stops.length]);
  const turn = (what: Figure | "behind") => setTurned((old) => ({ ...old, [what]: !old[what] }));
  function change(what: Figure | "photo", by: { x?: number; y?: number; times?: number; around?: Point }) {
    if (what !== "photo")
      return setMoved((old) => {
        const now = placeSprite(old[what] ?? first[what], whole, by, low);
        const other = what === "sprite" ? "buddy" : "sprite";
        return { ...old, [what]: now, ...(SAME_PIXELS && by.times && both ? { [other]: { ...(old[other] ?? first[other]), times: now.times } } : {}) };
      });
    if (!behindPhoto) return;
    const way = turned.behind ? -1 : 1; // a photo the other way round moves the other way in its own terms
    const around = by.around && { x: by.around.x * way, y: by.around.y };
    setPhotoMoved((old = firstPhoto) => placePhoto(old, behindPhoto, whole, { ...by, x: (by.x ?? 0) * way, around }));
  }

  const changed = !!moved.sprite || !!moved.buddy || !!photoMoved || turned.sprite || turned.buddy || turned.behind || backdrop !== stops[0];
  function reset() {
    setMoved({});
    setMatched(undefined);
    setPhotoMoved(undefined);
    setTurned({ sprite: false, buddy: false, behind: false });
    setBackdrop(stops[0]);
    canvas.current!.focus({ preventScroll: true }); // the key goes away
  }

  function toFront(one: Figure) {
    setFront(one);
    setMarked(true);
  }

  function choose(next: Creature | undefined) {
    setBuddy(next);
    toFront(next ? "buddy" : "sprite");
    const { times } = stand("sprite");
    setMatched(times);
    if (next) return setMoved((old) => ({ ...old, buddy: old.buddy && { ...old.buddy, times } })); // another one takes the place of the one before
    setMoved((old) => ({ sprite: old.sprite }));
    setTurned((old) => ({ ...old, buddy: false }));
  }

  /** From the window's pixels to the picture's, measured from the picture's middle. */
  function inPicture(at: Point) {
    const frame = canvas.current!.getBoundingClientRect();
    const scale = width / frame.width;
    return { x: (at.x - frame.left - frame.width / 2) * scale, y: (at.y - frame.top - frame.height / 2) * scale, scale };
  }

  /** Takes hold of the sprite or the buddy if one is there, the one in front first, and else of the photo. */
  function hold(point: Point) {
    const at = inPicture(point);
    const room = 12 * at.scale; // for a finger, beside a small sprite
    const [px, py] = [at.x + width / 2, at.y + height / 2];
    const touches = (one: Figure, room: number) => {
      const box = spriteBox(places[one], figures[one], size);
      return px > box.x - room && px < box.x + box.width + room && py > box.y - room && py < box.y + box.height + room;
    };
    const order: Figure[] = !both ? ["sprite"] : front === "buddy" ? ["buddy", "sprite"] : ["sprite", "buddy"];
    const found = order.find((one) => touches(one, 0)) ?? order.find((one) => touches(one, room)); // the room around one doesn't cover the other
    if (found) toFront(found);
    else setMarked(false);
    held.current = found ?? (behindPhoto ? "photo" : both ? undefined : "sprite");
  }

  function press(event: PointerEvent) {
    canvas.current!.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size === 1) hold({ x: event.clientX, y: event.clientY });
  }

  usePinch(canvas, {
    begin: (at) => fingers.current.size || hold(at),
    pinch: (times, at) => fingers.current.size || (held.current && change(held.current, { times, around: inPicture(at) })), // fingers on the screen do it themselves
  });

  function move(event: PointerEvent) {
    if (!held.current || !fingers.current.has(event.pointerId)) return;
    const before = grip([...fingers.current.values()]);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = grip([...fingers.current.values()]);
    const spread = before.apart && now.apart ? now.apart / before.apart : 1;
    const around = inPicture(now);
    change(held.current, { x: (now.x - before.x) * around.scale, y: (now.y - before.y) * around.scale, times: spread, around });
  }

  function lift(event: PointerEvent) {
    fingers.current.delete(event.pointerId);
    if (!fingers.current.size) held.current = undefined;
  }

  /** The arrow keys move the one in front, and with Shift the photo. Enter brings the other one to the front. */
  function type(event: KeyboardEvent) {
    if (event.key === "Enter" && both) return toFront(front === "buddy" ? "sprite" : "buddy");
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way) return;
    event.preventDefault();
    change(event.shiftKey ? "photo" : picked, { x: way[0] * (width / 50), y: way[1] * (width / 50) });
  }

  const flip = (label: string, what: Figure | "behind") => (
    <button type="button" className={styles.flip} aria-label={label} title={label} aria-pressed={turned[what]} disabled={what === "behind" && alone} onClick={() => turn(what)}>
      <Icon name="flip" className={styles.icon} />
    </button>
  );

  return (
    <Cabinet
      sign={sign}
      stage={stage}
      head={
        <>
          {onNew ? (
            <button type="button" className={`${machine.change} ${machine.new} ${styles.new}`} onClick={onNew}>
              <span className={machine.chevron} aria-hidden="true">
                ‹
              </span>
              New photo
            </button>
          ) : null}
          <div className={`${machine.options} ${styles.shapes}`} role="group" aria-label="Shape of the picture">
            {(Object.keys(SHAPES) as PictureShape[]).map((one) =>
              one === "photo" && !hasPhoto ? null : (
                <button key={one} type="button" aria-label={SHAPES[one]} title={SHAPES[one]} aria-pressed={one === shape} disabled={alone} onClick={() => setShape(one)}>
                  <Icon name={one} className={styles.outline} />
                </button>
              ),
            )}
          </div>
        </>
      }
      screen={
        <div data-screen data-finished data-lean={lean} data-buddies={!!creatures} className={`${machine.screen} ${styles.screen}`} style={{ "--shape": width / height } as CSSProperties}>
          <div className={`${machine.well} ${styles.view}`}>
            <canvas
              ref={canvas}
              tabIndex={0}
              role="img"
              aria-label={both ? "Trainer sprite and buddy. The arrow keys move the one in front, and with Shift the photo behind them. Enter changes which is in front." : "Trainer sprite. The arrow keys move it, and with Shift the photo behind it."}
              className={styles.picture}
              data-clear={alone}
              onPointerDown={press}
              onPointerMove={move}
              onPointerUp={lift}
              onPointerCancel={lift}
              onKeyDown={type}
            />
            {changed ? (
              <button type="button" className={styles.reset} aria-label="Reset the picture" onClick={reset}>
                Reset
              </button>
            ) : null}
          </div>
          <div className={`${machine.options} ${styles.controls}`}>
            <div className={styles.line} role="group" aria-label="Scene">
              <span aria-hidden="true">Scene</span>
              <button type="button" className={styles.arrow} aria-label="Scene before" onClick={() => step(-1)}>
                <Icon name="left" className={styles.icon} />
              </button>
              {lean ? null : <div className={styles.lamps} aria-hidden="true">
                {stops.map((one) => (
                  <span key={one} data-lit={one === backdrop} />
                ))}
              </div>}
              <button type="button" className={styles.arrow} aria-label="Next scene" onClick={() => step(1)}>
                <Icon name="right" className={styles.icon} />
              </button>
            </div>
            {backdrop === "color" ? (
              <div className={styles.colors} role="group" aria-label="Color">
                {COLORS.map((one, i) => (
                  <button key={one} type="button" aria-label={`Color ${i + 1}`} aria-pressed={one === color} style={{ background: one }} onClick={() => setColor(one)} />
                ))}
                <input type="color" aria-label="Any color" value={color} onChange={(event) => setColor(event.target.value)} />
              </div>
            ) : (
              <div className={styles.line}>
                <span /> {/* the scene's label is for both lines */}
                {lean && !behindPhoto ? <i /> : <input type="range" aria-label="Size of the photo" disabled={!behindPhoto} min={1} max={MOST_ZOOM} step={0.01} value={behindPhoto ? photoPlace.zoom : 1} onChange={(event) => change("photo", { times: event.target.valueAsNumber / photoPlace.zoom })} />}
                {lean && alone ? null : flip("Flip the background", "behind")}
              </div>
            )}
            {creatures ? <Buddy source={creatures} buddy={buddy} read={creature} chosen={marked && picked === "buddy"} onChoose={() => toFront("buddy")} onBuddy={choose} /> : null}
            <div className={styles.line}>
              <span aria-hidden="true">{picked === "buddy" ? "Buddy" : "Sprite"}</span>
              <input type="range" aria-label={`Size of the ${picked}`} min={low < TIMES.least ? below : TIMES.least} max={TIMES.most} step={TIMES.step} value={stand(picked).times < TIMES.least ? below : stand(picked).times} onChange={(event) => change(picked, { times: event.target.valueAsNumber / (moved[picked] ?? first[picked]).times })} />
              {flip(`Flip the ${picked}`, picked)}
            </div>
            <div className={styles.line} role="group" aria-label="Outline and shadow">
              <span aria-hidden="true">Outline</span>
              {STROKES.map((one) => (
                <button key={one} type="button" className={styles.number} aria-label={`Outline ${one}`} aria-pressed={one === stroke} onClick={() => setStroke(one)}>
                  {one}
                </button>
              ))}
              <button type="button" className={styles.shadow} aria-label="Shadow" title="Shadow" aria-pressed={shadow} onClick={() => setShadow(!shadow)}>
                <Icon name="shadow" className={styles.icon} />
              </button>
            </div>
          </div>
        </div>
      }
      keys={
        <div className={`${machine.keys} ${machine.saves} ${styles.keys}`} data-lean={lean}>
          <a ref={mainKey} href={files?.pngUrl ?? "#"} download="spritebooth.png" className={machine.key} aria-disabled={!files} onClick={(event) => (files ? save(event, files) : event.preventDefault())}>
            {lean ? null : <Icon name="save" className={machine.icon} />}
            <span>
              Save PNG
              {lean ? null : <small>
                {saves.width} × {saves.height}
              </small>}
            </span>
          </a>
          <a href={files?.svgUrl ?? "#"} download="spritebooth.svg" className={`${machine.key} ${machine.light}`} data-blocked={onPhoto} aria-disabled={!files?.svgUrl} onClick={(event) => files?.svgUrl || event.preventDefault()}>
            {lean ? null : <Icon name="save" className={machine.icon} />}
            <span>
              Save vector
              {lean && !onPhoto ? null : <small>
                {onPhoto ? (
                  <>
                    <Icon name="none" className={styles.none} /> Photo bg
                  </>
                ) : (
                  "Scalable"
                )}
              </small>}
            </span>
          </a>
          <button type="button" className={`${machine.key} ${machine.light} ${machine.share}`} aria-label="Share" title="Share" data-copied={shared === "copied"} onClick={() => files && share(files)}>
            <Icon name="share" className={machine.icon} />
          </button>
        </div>
      }
    >
      <div className={machine.unseen} aria-live="polite">
        {shared === "copied" ? "Copied" : chosen ? NAMES[backdrop] : null}
      </div>
      <div role="alert">{missing.includes("sprite") ? "Your sprite didn't load. Reload the page." : shared === "failed" ? SHARING_FAILED : null}</div>
      {saved ? <div>You made this one already.</div> : null}
      {children ?? (
        <Link href={`/sprite/${run}`} className={page.quiet}>
          Its page
        </Link>
      )}
    </Cabinet>
  );
}

type Made = Omit<Placed, "place">;

function useSticker(pixels: Pixels | undefined, turned: boolean, stroke: number, shadow: boolean): Made | undefined {
  return useMemo(() => {
    if (!pixels) return;
    const own = turned ? mirror(pixels) : pixels;
    return { whole: sticker(own, stroke, shadow), pieces: pieces(own, stroke, shadow) };
  }, [pixels, turned, stroke, shadow]);
}

/** Stays the same while the place's values do, because the place can be a new one each time. */
function usePlaced(made: Made | undefined, { x, y, times }: SpritePlace): Placed | undefined {
  return useMemo(() => made && { ...made, place: { x, y, times } }, [made, x, y, times]);
}

/** The whole sticker fills the picture. */
function onlySticker(made: Pixels): ReturnType<typeof cutClose> {
  const figure = bounds(made);
  const place = { x: (figure.x + figure.width / 2) / made.width, y: (figure.y + figure.height / 2) / made.height, times: SAVED };
  return { size: { width: made.width * SAVED, height: made.height * SAVED }, places: [place] };
}

/** Between the fingers, and how far apart they are. 0 for a single one. */
function grip(all: Point[]) {
  const [one, two = one] = all;
  return { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2, apart: Math.hypot(one.x - two.x, one.y - two.y) };
}
