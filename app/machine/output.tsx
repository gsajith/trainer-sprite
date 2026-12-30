"use client";

import Link from "next/link";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Box } from "@/lib/jev";
import { firstPlace, least, MOST_ZOOM, mostTimes, photoBox, type PhotoPlace, pictureSize, type PictureShape, placePhoto, placeSprite, sizeOnPhoto, spriteBox, type SpritePlace, WHOLE } from "@/lib/scene";
import { type Size, spriteSize } from "@/lib/sprite-size";
import { mirror, type Pixels, SAVED, sticker } from "@/lib/sticker";
import { useLook } from "../lineup/lineup";
import page from "../lineup/lineup.module.css";
import { COLORS, loadScenery, type Scenery, sceneryPixels } from "./backdrops";
import { Icon } from "./icons";
import { useJiggle } from "./jiggle";
import { Cabinet, type Sign } from "./machine";
import machine from "./machine.module.css";
import { controlsIn, type Stage } from "./move";
import styles from "./output.module.css";
import { type Behind, bounds, drawPicture, type Picture, pngPicture, readPhoto, readPixels, vectorPicture } from "./picture";
import { usePinch } from "./pinch";
import { isStill } from "./reshape";
import { SHARING_FAILED, useSaving } from "./saving";

const STROKES = [0, 1, 2, 3];

type Backdrop = "photo" | Scenery | "color" | "clear";
const ORDER: Backdrop[] = ["photo", "meadow", "night", "color", "clear"];
/** For a screen reader. The eye sees the picture. */
const NAMES: Record<Backdrop, string> = { photo: "Your photo", meadow: "Meadow", night: "Meadow at night", color: "Plain color", clear: "Transparent" };

/** The keys' icons have the same names. */
const SHAPES: Record<PictureShape, string> = { tall: "Tall picture", square: "Square picture", wide: "Wide picture", photo: "Picture in the photo's shape" };

type Point = { x: number; y: number };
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
  /** For /screens: the share key copies, even where the device can share. */
  copies?: boolean;
  /** For /screens: the sprite, the photo and the scenery never arrive. */
  held?: boolean;
  /** For the video on /screens: where the sprite lands, in place of its usual place. */
  starts?: SpritePlace;
  /** Gets what the picture shows, for the sprite's way onto it (entrance.tsx). */
  drawnRef?: RefObject<Picture | undefined>;
  /** What stands below the machine in place of the way to the sprite's page. */
  children?: ReactNode;
};

/** The machine with a finished sprite: a picture of it on a scene, everything that changes the picture, and the files. All of it happens in the browser, and no photo is sent anywhere. */
export function Output({ sign, stage, photo, person, sprite, run, saved, mainKey, onNew, copies, held: holdsBack, starts, drawnRef, children }: Props) {
  const { look } = useLook();
  const [shape, setShape] = useState<PictureShape>("tall");
  const [stroke, setStroke] = useState(1);
  const [shadow, setShadow] = useState(true);
  const [turned, setTurned] = useState({ sprite: false, behind: false });
  const [chosen, setBackdrop] = useState<Backdrop>();
  const [color, setColor] = useState(COLORS[0]);
  const [missing, setMissing] = useState<(Backdrop | "sprite")[]>([]); // what didn't load
  const [taken, setTaken] = useState<HTMLCanvasElement>(); // the photo, once it is read
  const [photoMoved, setPhotoMoved] = useState<PhotoPlace>();
  const [moved, setMoved] = useState(starts);
  const [pixels, setPixels] = useState<Pixels>();
  const [scenery, setScenery] = useState<Awaited<ReturnType<typeof loadScenery>>>();
  const [shown, setShown] = useState<Size>(); // how many of the window's pixels the picture takes
  const [files, setFiles] = useState<{ png: File; pngUrl: string; svgUrl?: string }>();
  const { shared, save, share } = useSaving(copies);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, Point>());
  const held = useRef<"sprite" | "photo">(undefined); // what the fingers or a pinch have hold of
  const [grabbed, setGrabbed] = useState(false);
  const busy = useRef(stage !== "arrive" ? 0 : isStill() ? look.swap / 2 : controlsIn(look)); // making the files would make the way onto the screen stutter

  const hasPhoto = !!photo && !missing.includes("photo");
  const stops = ORDER.filter((one) => (one === "photo" ? hasPhoto : !missing.includes(one)));
  const backdrop = chosen && stops.includes(chosen) ? chosen : stops[0];
  const [onPhoto, alone] = [backdrop === "photo", backdrop === "clear"];
  const behindPhoto = onPhoto ? taken : undefined;
  const made = useMemo(() => pixels && sticker(turned.sprite ? mirror(pixels) : pixels, stroke, shadow), [pixels, turned.sprite, stroke, shadow]);
  const figure = made ? bounds(made) : spriteSize(sprite);
  // With nothing behind it, the picture is the sticker alone, cut close.
  // Everything is placed as on a picture of this size, so that nothing moves from one scene to the next.
  const { width, height } = alone && made ? { width: made.width * SAVED, height: made.height * SAVED } : pictureSize(shape, taken);
  const size = useMemo(() => ({ width, height }), [width, height]);
  const saves = behindPhoto ? sizeOnPhoto(shape, behindPhoto) : size; // what the file has, which a small photo keeps smaller
  const middle = person && { x: (person.left + person.right) / 2, y: (person.top + person.bottom) / 2 };
  const firstPhoto = middle ? { ...middle, zoom: 1 } : WHOLE;
  const photoPlace = photoMoved ?? firstPhoto;

  const placed = taken && photoBox(firstPhoto, taken, size);
  const across = placed && middle ? (placed.x + middle.x * placed.width) / width : 0.5;
  const first = firstPlace(figure, size, hasPhoto ? (turned.behind ? 1 - across : across) : undefined);
  const place = alone && made ? onlySticker(made) : moved ? placeSprite(moved, figure, size, {}) : first;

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
    const frame = canvas.current!;
    const watch = new ResizeObserver(([{ contentRect }]) => {
      const times = devicePixelRatio * (frame.getBoundingClientRect().width / contentRect.width || 1); // the video on /screens draws the page larger
      setShown({ width: Math.round(contentRect.width * times), height: Math.round(contentRect.height * times) });
    });
    watch.observe(frame);
    return () => watch.disconnect();
  }, []);

  // The files are ready before a press, because a browser only opens its share sheet or the clipboard right after one. They wait until the hand rests.
  const { x, y, times } = place;
  const picture = useMemo<Picture | undefined>(() => made && { size, behind: behind === "waiting" ? undefined : behind, turned: turned.behind, sticker: made, place: { x, y, times } }, [made, size, behind, turned.behind, x, y, times]);
  useEffect(() => {
    if (picture && shown?.width) drawPicture(canvas.current!, picture, shown);
  }, [picture, shown]);
  useEffect(() => {
    if (drawnRef && behind !== "waiting") drawnRef.current = picture;
  }, [drawnRef, picture, behind]);
  useJiggle({
    canvas,
    picture,
    shown,
    stage,
    ready: !alone && !!picture && behind !== "waiting",
    touched: grabbed || !!moved || turned.sprite || stroke !== 1 || !shadow,
  });
  useEffect(() => {
    if (!picture || behind === "waiting") return;
    let gone = false;
    const urls: string[] = [];
    const address = (blob: Blob) => (urls.push(URL.createObjectURL(blob)), urls.at(-1)!);
    const timer = setTimeout(async () => {
      const file = await pngPicture(picture, { width: saves.width, height: saves.height });
      if (gone) return;
      const png = new File([file], "spritebooth.png", { type: "image/png" });
      const drawing = vectorPicture(picture);
      setFiles({ png, pngUrl: address(png), svgUrl: drawing && address(new Blob([drawing], { type: "image/svg+xml" })) });
    }, busy.current + 200);
    busy.current = 0;
    return () => {
      gone = true;
      clearTimeout(timer);
      setFiles(undefined);
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [picture, behind, saves.width, saves.height]);

  const step = (by: number) => setBackdrop(stops[(stops.indexOf(backdrop) + by + stops.length) % stops.length]);
  const turn = (what: "sprite" | "behind") => setTurned((old) => ({ ...old, [what]: !old[what] }));
  function change(what: "sprite" | "photo", by: { x?: number; y?: number; times?: number; around?: Point }) {
    if (alone) return;
    if (what === "sprite") return setMoved((old = first) => placeSprite(old, figure, size, by));
    if (!behindPhoto) return;
    const way = turned.behind ? -1 : 1; // a photo the other way round moves the other way in its own terms
    const around = by.around && { x: by.around.x * way, y: by.around.y };
    setPhotoMoved((old = firstPhoto) => placePhoto(old, behindPhoto, size, { ...by, x: (by.x ?? 0) * way, around }));
  }

  const changed = !!moved || !!photoMoved || turned.sprite || turned.behind || backdrop !== stops[0];
  function reset() {
    setMoved(undefined);
    setPhotoMoved(undefined);
    setTurned({ sprite: false, behind: false });
    setBackdrop(stops[0]);
    canvas.current!.focus({ preventScroll: true }); // the key goes away
  }

  /** From the window's pixels to the picture's, measured from the picture's middle. */
  function inPicture(at: Point) {
    const frame = canvas.current!.getBoundingClientRect();
    const scale = width / frame.width;
    return { x: (at.x - frame.left - frame.width / 2) * scale, y: (at.y - frame.top - frame.height / 2) * scale, scale };
  }

  /** Takes hold of the sprite if it is there, and else of the photo. */
  function hold(point: Point) {
    const at = inPicture(point);
    const box = spriteBox(place, figure, size);
    const room = 12 * at.scale; // for a finger, beside a small sprite
    const [px, py] = [at.x + width / 2, at.y + height / 2];
    const onSprite = px > box.x - room && px < box.x + box.width + room && py > box.y - room && py < box.y + box.height + room;
    held.current = behindPhoto && !onSprite ? "photo" : "sprite";
    if (onSprite) setGrabbed(true);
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

  /** The arrow keys move the sprite, and with Shift the photo. */
  function type(event: KeyboardEvent) {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way) return;
    event.preventDefault();
    change(event.shiftKey ? "photo" : "sprite", { x: way[0] * (width / 50), y: way[1] * (width / 50) });
  }

  const flip = (label: string, what: "sprite" | "behind") => (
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
        <div data-screen data-finished className={`${machine.screen} ${styles.screen}`} style={{ "--shape": width / height } as CSSProperties}>
          <div className={`${machine.well} ${styles.view}`}>
            <canvas
              ref={canvas}
              tabIndex={0}
              role="img"
              aria-label="Trainer sprite. The arrow keys move it, and with Shift the photo behind it."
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
              <div className={styles.lamps} aria-hidden="true">
                {stops.map((one) => (
                  <span key={one} data-lit={one === backdrop} />
                ))}
              </div>
              <button type="button" className={styles.arrow} aria-label="Next scene" onClick={() => step(1)}>
                <Icon name="right" className={styles.icon} />
              </button>
            </div>
            <div className={styles.line}>
              <span aria-hidden="true">Sprite</span>
              <input type="range" aria-label="Size of the sprite" disabled={alone} min={least(figure, size)} max={mostTimes(figure, size)} step={0.1} value={times} onChange={(event) => change("sprite", { times: event.target.valueAsNumber / times })} />
              {flip("Flip the sprite", "sprite")}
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
                <span aria-hidden="true">Photo</span>
                <input type="range" aria-label="Size of the photo" disabled={!behindPhoto} min={1} max={MOST_ZOOM} step={0.01} value={behindPhoto ? photoPlace.zoom : 1} onChange={(event) => change("photo", { times: event.target.valueAsNumber / photoPlace.zoom })} />
                {flip("Flip the background", "behind")}
              </div>
            )}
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
        <div className={`${machine.keys} ${machine.saves} ${styles.keys}`}>
          <a ref={mainKey} href={files?.pngUrl ?? "#"} download="spritebooth.png" className={machine.key} aria-disabled={!files} onClick={(event) => (files ? save(event, files) : event.preventDefault())}>
            <Icon name="save" className={machine.icon} />
            <span>
              Save PNG
              <small>
                {saves.width} × {saves.height}
              </small>
            </span>
          </a>
          <a href={files?.svgUrl ?? "#"} download="spritebooth.svg" className={`${machine.key} ${machine.light}`} data-blocked={onPhoto} aria-disabled={!files?.svgUrl} onClick={(event) => files?.svgUrl || event.preventDefault()}>
            <Icon name="save" className={machine.icon} />
            <span>
              Save vector
              <small>
                {onPhoto ? (
                  <>
                    <Icon name="none" className={styles.none} /> Photo bg
                  </>
                ) : (
                  "Scalable"
                )}
              </small>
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

/** The whole sticker fills the picture. */
function onlySticker(made: Pixels): SpritePlace {
  const figure = bounds(made);
  return { x: (figure.x + figure.width / 2) / made.width, y: (figure.y + figure.height / 2) / made.height, times: SAVED };
}

/** Between the fingers, and how far apart they are. 0 for a single one. */
function grip(all: Point[]) {
  const [one, two = one] = all;
  return { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2, apart: Math.hypot(one.x - two.x, one.y - two.y) };
}
