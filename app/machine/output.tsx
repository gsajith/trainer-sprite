"use client";

import Link from "next/link";
import { type ChangeEvent, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Box } from "@/lib/jev";
import { firstPlace, MOST_ZOOM, mostTimes, photoBox, pictureSize, placePhoto, placeSprite, type PhotoPlace, spriteBox, type SpritePlace, WHOLE } from "@/lib/scene";
import { NOT_A_PHOTO } from "@/lib/shrink";
import { spriteSize } from "@/lib/sprite-size";
import { mirror, type Pixels, sticker } from "@/lib/sticker";
import { load } from "../lineup/figure";
import { useLook } from "../lineup/lineup";
import page from "../lineup/lineup.module.css";
import { COLORS, loadScenery, type Scenery, sceneryPixels } from "./backdrops";
import { Icon } from "./icons";
import { Cabinet, type Sign } from "./machine";
import machine from "./machine.module.css";
import type { Stage } from "./move";
import styles from "./output.module.css";
import { type Behind, bounds, drawPicture, type Picture, readPhoto, vectorPicture } from "./picture";
import { SHARING_FAILED, useSaving } from "./saving";

const STROKES = [0, 1, 2, 3];

type PhotoName = "own" | "upload";
type Backdrop = PhotoName | Scenery | "color" | "clear";
const ORDER: Backdrop[] = ["own", "upload", "meadow", "night", "color", "grid", "curtain", "dots", "clear"];
/** For a screen reader. The eye sees the picture. */
const NAMES: Record<Backdrop, string> = { own: "Your photo", upload: "Uploaded photo", meadow: "Meadow", night: "Meadow at night", color: "Plain color", grid: "Grid", curtain: "Curtain", dots: "Dots", clear: "Transparent" };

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
  /** What stands below the machine in place of the way to the sprite's page. */
  children?: ReactNode;
};

/** The machine with a finished sprite: a picture of it on a background, everything that changes the picture, and the files. All of it happens in the browser, and no photo is sent anywhere. */
export function Output({ sign, stage, photo, person, sprite, run, saved, mainKey, onNew, copies, children }: Props) {
  const { swap, shape } = useLook().look;
  const [stroke, setStroke] = useState(1);
  const [shadow, setShadow] = useState(true);
  const [turned, setTurned] = useState({ sprite: false, behind: false });
  const [chosen, setBackdrop] = useState<Backdrop>();
  const [color, setColor] = useState(COLORS[0]);
  const [photos, setPhotos] = useState<Partial<Record<PhotoName, HTMLCanvasElement>>>({});
  const [places, setPlaces] = useState<Partial<Record<PhotoName, PhotoPlace>>>({});
  const [moved, setMoved] = useState<SpritePlace>(); // until then it stands where it looks good on each background
  const [pixels, setPixels] = useState<Pixels>();
  const [scenery, setScenery] = useState<Awaited<ReturnType<typeof loadScenery>>>();
  const [files, setFiles] = useState<{ png: File; pngUrl: string; svgUrl?: string }>();
  const [unread, setUnread] = useState(false);
  const { shared, save, share } = useSaving(copies);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const fingers = useRef(new Map<number, Point>());
  const held = useRef<{ what: "sprite" | "photo"; times: number }>(undefined);
  const busy = useRef(stage === "arrive" ? swap / 2 : 0); // making the files would make the first flip stutter

  const stops = ORDER.filter((one) => (one === "own" ? !!photo : one !== "upload" || !!photos.upload));
  const backdrop = chosen ?? stops[0];
  const name = backdrop === "own" || backdrop === "upload" ? backdrop : undefined;
  const behindPhoto = name && photos[name];
  const { width, height } = pictureSize(shape, behindPhoto);
  const size = useMemo(() => ({ width, height }), [width, height]);
  const made = useMemo(() => pixels && sticker(turned.sprite ? mirror(pixels) : pixels, stroke, shadow), [pixels, turned.sprite, stroke, shadow]);
  const figure = made ? bounds(made) : spriteSize(sprite);
  const photoPlace = name && (places[name] ?? (name === "own" && person ? { x: (person.left + person.right) / 2, y: (person.top + person.bottom) / 2, zoom: 1 } : WHOLE));

  const placed = behindPhoto && photoPlace && photoBox(photoPlace, behindPhoto, size);
  const across = placed && name === "own" && person ? (placed.x + ((person.left + person.right) / 2) * placed.width) / width : 0.5;
  const place = moved ?? firstPlace(figure, size, name && (turned.behind ? 1 - across : across));

  const behind = useMemo<Behind>(() => {
    if (backdrop === "clear") return;
    if (backdrop === "color") return { color };
    if (backdrop === "own" || backdrop === "upload") return behindPhoto && photoPlace && { photo: behindPhoto, place: photoPlace };
    return scenery && { pixels: sceneryPixels(scenery[backdrop], size), unit: scenery[backdrop].unit };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the place by its values, because it can be a new one each time
  }, [backdrop, color, behindPhoto, photoPlace?.x, photoPlace?.y, photoPlace?.zoom, scenery, size]);

  useEffect(() => {
    let gone = false;
    loadScenery().then((all) => gone || setScenery(all));
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    let gone = false;
    load(sprite).then((picture) => {
      if (gone || !picture) return;
      const size = { width: picture.naturalWidth, height: picture.naturalHeight };
      const context = Object.assign(document.createElement("canvas"), size).getContext("2d", { willReadFrequently: true })!;
      context.drawImage(picture, 0, 0);
      setPixels({ ...size, data: context.getImageData(0, 0, size.width, size.height).data as Pixels["data"] });
    });
    return () => {
      gone = true;
    };
  }, [sprite]);

  useEffect(() => {
    if (!photo) return;
    let gone = false;
    readPhoto(photo).then((own) => gone || setPhotos((now) => ({ ...now, own })));
    return () => {
      gone = true;
    };
  }, [photo]);

  // The files are ready before a press, because a browser only opens its share sheet or the clipboard right after one. They wait until the hand rests.
  const { x, y, times } = place;
  useEffect(() => {
    if (!made) return;
    const picture: Picture = { size, behind, turned: turned.behind, sticker: made, place: { x, y, times } };
    drawPicture(canvas.current!, picture);
    let gone = false;
    const urls: string[] = [];
    const address = (blob: Blob) => (urls.push(URL.createObjectURL(blob)), urls.at(-1)!);
    const timer = setTimeout(() => {
      canvas.current?.toBlob((blob) => {
        if (gone || !blob) return;
        const png = new File([blob], "spritebooth.png", { type: "image/png" });
        const drawing = vectorPicture(picture);
        setFiles({ png, pngUrl: address(png), svgUrl: drawing && address(new Blob([drawing], { type: "image/svg+xml" })) });
      });
    }, busy.current + 200);
    busy.current = 0;
    return () => {
      gone = true;
      clearTimeout(timer);
      setFiles(undefined);
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [made, behind, turned.behind, size, x, y, times]);

  const step = (by: number) => setBackdrop(stops[(stops.indexOf(backdrop) + by + stops.length) % stops.length]);
  const turn = (what: "sprite" | "behind") => setTurned({ ...turned, [what]: !turned[what] });
  function change(what: "sprite" | "photo", by: { x?: number; y?: number; times?: number; around?: Point }) {
    if (what === "sprite") return setMoved(placeSprite(place, figure, size, by));
    if (!name || !behindPhoto || !photoPlace) return;
    const way = turned.behind ? -1 : 1; // a photo the other way round moves the other way in its own terms
    const around = by.around && { x: by.around.x * way, y: by.around.y };
    setPlaces({ ...places, [name]: placePhoto(photoPlace, behindPhoto, size, { ...by, x: (by.x ?? 0) * way, around }) });
  }

  /** From the window's pixels to the picture's, measured from the picture's middle. */
  function inPicture(at: Point) {
    const frame = canvas.current!.getBoundingClientRect();
    const scale = width / frame.width;
    return { x: (at.x - frame.left - frame.width / 2) * scale, y: (at.y - frame.top - frame.height / 2) * scale, scale };
  }

  function press(event: PointerEvent) {
    canvas.current!.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size > 1) return;
    const at = inPicture({ x: event.clientX, y: event.clientY });
    const box = spriteBox(place, figure, size);
    const room = 12 * at.scale; // for a finger, beside a small sprite
    const [px, py] = [at.x + width / 2, at.y + height / 2];
    const onSprite = px > box.x - room && px < box.x + box.width + room && py > box.y - room && py < box.y + box.height + room;
    held.current = { what: behindPhoto && !onSprite ? "photo" : "sprite", times: place.times };
  }

  function move(event: PointerEvent) {
    if (!held.current || !fingers.current.has(event.pointerId)) return;
    const before = grip([...fingers.current.values()]);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = grip([...fingers.current.values()]);
    const spread = before.apart && now.apart ? now.apart / before.apart : 1;
    const around = inPicture(now);
    const by = { x: (now.x - before.x) * around.scale, y: (now.y - before.y) * around.scale };
    if (held.current.what === "photo") return change("photo", { ...by, times: spread, around });
    held.current.times *= spread; // the sprite goes in whole steps, the fingers don't
    change("sprite", { ...by, times: held.current.times });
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

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so picking the same file again still counts as a change
    if (!file) return;
    const url = URL.createObjectURL(file);
    const picture = await readPhoto(url);
    URL.revokeObjectURL(url);
    setUnread(!picture);
    if (!picture) return;
    setPhotos((now) => ({ ...now, upload: picture }));
    setPlaces((now) => ({ ...now, upload: undefined }));
    setBackdrop("upload");
  }

  const flip = (label: string, what: "sprite" | "behind") => (
    <button type="button" className={styles.flip} aria-label={label} title={label} aria-pressed={turned[what]} onClick={() => turn(what)}>
      <Icon name="flip" className={styles.icon} />
    </button>
  );

  return (
    <Cabinet
      sign={sign}
      stage={stage}
      head={
        onNew ? (
          <button type="button" className={`${machine.change} ${machine.new} ${styles.new}`} onClick={onNew}>
            <span className={machine.chevron} aria-hidden="true">
              ‹
            </span>
            New photo
          </button>
        ) : null
      }
      screen={
        <div data-screen data-finished className={`${machine.screen} ${styles.screen}`} style={{ "--shape": width / height } as CSSProperties}>
          <div className={`${machine.well} ${styles.view}`}>
            <canvas
              ref={canvas}
              width={width}
              height={height}
              tabIndex={0}
              role="img"
              aria-label="Trainer sprite. The arrow keys move it, and with Shift the photo behind it."
              className={styles.picture}
              data-clear={backdrop === "clear"}
              onPointerDown={press}
              onPointerMove={move}
              onPointerUp={lift}
              onPointerCancel={lift}
              onKeyDown={type}
            />
          </div>
          <div className={`${machine.options} ${styles.controls}`}>
            <div className={styles.line} role="group" aria-label="Background">
              <button type="button" className={styles.arrow} aria-label="Background before" onClick={() => step(-1)}>
                <Icon name="left" className={styles.icon} />
              </button>
              <div className={styles.lamps} aria-hidden="true">
                {stops.map((one) => (
                  <span key={one} data-lit={one === backdrop} />
                ))}
              </div>
              <button type="button" className={styles.arrow} aria-label="Next background" onClick={() => step(1)}>
                <Icon name="right" className={styles.icon} />
              </button>
              {flip("Flip the background", "behind")}
            </div>
            <div className={styles.line}>
              <span aria-hidden="true">Sprite</span>
              <input type="range" aria-label="Size of the sprite" min={1} max={mostTimes(figure, size)} value={times} onChange={(event) => change("sprite", { times: event.target.valueAsNumber })} />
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
                <input type="range" aria-label="Size of the photo" disabled={!behindPhoto} min={1} max={MOST_ZOOM} step={0.01} value={(behindPhoto && photoPlace?.zoom) || 1} onChange={(event) => change("photo", { times: event.target.valueAsNumber / photoPlace!.zoom })} />
                <button type="button" onClick={() => picker.current?.click()}>
                  Upload
                </button>
              </div>
            )}
            <div className={styles.line} role="group" aria-label="Outline and shadow">
              <span aria-hidden="true">Outline</span>
              {STROKES.map((one) => (
                <button key={one} type="button" className={styles.number} aria-label={`Outline ${one}`} aria-pressed={one === stroke} onClick={() => setStroke(one)}>
                  {one}
                </button>
              ))}
              <button type="button" className={styles.shadow} aria-pressed={shadow} onClick={() => setShadow(!shadow)}>
                Shadow
              </button>
            </div>
          </div>
          <input ref={picker} type="file" accept="image/*" hidden aria-label="Upload a photo" onChange={upload} />
        </div>
      }
      keys={
        <div className={`${machine.keys} ${machine.saves} ${styles.keys}`}>
          <a ref={mainKey} href={files?.pngUrl ?? "#"} download="spritebooth.png" className={machine.key} aria-disabled={!files} onClick={(event) => (files ? save(event, files) : event.preventDefault())}>
            <Icon name="save" className={machine.icon} />
            <span>
              Save PNG
              <small>
                {width} × {height}
              </small>
            </span>
          </a>
          <a href={files?.svgUrl ?? "#"} download="spritebooth.svg" className={`${machine.key} ${machine.light}`} data-blocked={!!name} aria-disabled={!files?.svgUrl} onClick={(event) => files?.svgUrl || event.preventDefault()}>
            <Icon name="save" className={machine.icon} />
            <span>
              Save vector
              <small>Scalable</small>
            </span>
          </a>
          <button type="button" className={`${machine.key} ${machine.light} ${machine.share}`} aria-label="Share" title="Share" data-copied={shared === "copied"} onClick={() => files && share(files)}>
            <Icon name="share" className={machine.icon} />
          </button>
        </div>
      }
    >
      <div className={machine.unseen} aria-live="polite">
        {shared === "copied" ? "Copied" : chosen ? NAMES[chosen] : null}
      </div>
      <div role="alert">{shared === "failed" ? SHARING_FAILED : unread ? NOT_A_PHOTO : null}</div>
      {saved ? <div>You made this one already.</div> : null}
      {children ?? (
        <Link href={`/sprite/${run}`} className={page.quiet}>
          Its page
        </Link>
      )}
    </Cabinet>
  );
}

/** Between the fingers, and how far apart they are. 0 for a single one. */
function grip(all: Point[]) {
  const [one, two = one] = all;
  return { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2, apart: Math.hypot(one.x - two.x, one.y - two.y) };
}
