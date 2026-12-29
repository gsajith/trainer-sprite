"use client";

import { type ChangeEvent, type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import { firstPlace, photoBox, type PhotoPlace, pictureSize, placePhoto, placeSprite, spriteBox, type SpritePlace, WHOLE } from "@/lib/scene";
import { NOT_A_PHOTO } from "@/lib/shrink";
import type { Pixels } from "@/lib/sticker";
import { load } from "../lineup/figure";
import { useLook } from "../lineup/lineup";
import { COLORS, loadScenery, type Scenery } from "./backdrops";
import styles from "./editor.module.css";
import { Icon } from "./icons";
import { Cabinet } from "./machine";
import machine from "./machine.module.css";
import { paint } from "./paint";
import { SHARING_FAILED, useSaving } from "./saving";

type PhotoName = "own" | "upload";
type Backdrop = PhotoName | Scenery | "color" | "clear";
const ORDER: Backdrop[] = ["own", "upload", "meadow", "night", "color", "grid", "curtain", "dots", "clear"];
/** For a screen reader. The eye sees the picture. */
const NAMES: Record<Backdrop, string> = { own: "Your photo", upload: "Uploaded photo", meadow: "Meadow", night: "Meadow at night", color: "Plain color", grid: "Grid", curtain: "Curtain", dots: "Dots", clear: "Transparent" };

/** What somebody has arranged. The machine keeps it, so that it is still there when they come back from the sticker's settings. */
export type Arrangement = {
  backdrop?: Backdrop;
  color: string;
  sprite?: SpritePlace;
  photos: Partial<Record<PhotoName, HTMLCanvasElement>>;
  places: Record<PhotoName, PhotoPlace>;
};
export const NOTHING_YET: Arrangement = { color: COLORS[0], photos: {}, places: { own: WHOLE, upload: WHOLE } };

type Props = {
  /** The sprite with its stroke and shadow, as on the result. */
  sticker: Pixels;
  /** Gone after a reload, because the site never stores it. */
  photo?: string;
  arrangement: Arrangement;
  onArrange: (change: (now: Arrangement) => Arrangement) => void;
  onClose: () => void;
  copies?: boolean;
};

const PHOTO_STEP = 1.15;

/** The machine as an editor: the sprite on a background, to move and scale, and the picture of it as a file. All of it happens in the browser: no photo is sent anywhere. */
export function Editor({ sticker, photo, arrangement, onArrange, onClose, copies }: Props) {
  const { shape } = useLook().look;
  const { shared, save, share } = useSaving(copies);
  const [scenery, setScenery] = useState<Awaited<ReturnType<typeof loadScenery>>>();
  const [file, setFile] = useState<{ png: File; pngUrl: string }>();
  const [unread, setUnread] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const held = useRef<{ what: "sprite" | "photo"; times: number }>(undefined);

  const { photos, places, color } = arrangement;
  const stops = ORDER.filter((one) => (one === "own" ? !!photo : one !== "upload" || !!photos.upload));
  const backdrop = arrangement.backdrop ?? stops[0];
  const behind = backdrop === "own" || backdrop === "upload" ? backdrop : undefined;
  const picture = behind && photos[behind];
  const size = pictureSize(shape, picture);
  const figure = bounds(sticker);
  const place = arrangement.sprite ?? firstPlace(figure, size);

  const arrange = (change: Partial<Arrangement>) => onArrange((now) => ({ ...now, ...change }));
  const step = (by: number) => arrange({ backdrop: stops[(stops.indexOf(backdrop) + by + stops.length) % stops.length] });
  const change = (what: "sprite" | "photo", by: { x?: number; y?: number; times?: number; around?: { x: number; y: number } }) => {
    if (what === "sprite") arrange({ sprite: placeSprite(place, figure, size, by) });
    else if (behind && picture) arrange({ places: { ...places, [behind]: placePhoto(places[behind], picture, size, by) } });
  };

  useEffect(() => {
    let gone = false;
    loadScenery().then((all) => gone || setScenery(all));
    canvas.current?.focus({ preventScroll: true });
    return () => {
      gone = true;
    };
  }, []);

  const keep = useEffectEvent((name: PhotoName, photo: HTMLCanvasElement) => onArrange((now) => ({ ...now, photos: { ...now.photos, [name]: photo } })));
  const hasOwn = !!photos.own;
  useEffect(() => {
    if (!photo || hasOwn) return;
    let gone = false;
    read(photo).then((picture) => !gone && picture && keep("own", picture));
    return () => {
      gone = true;
    };
  }, [photo, hasOwn]);

  // The canvas is the picture itself, only shown smaller, so what is saved is what was seen.
  const { x, y, times } = place;
  const photoPlace = behind && places[behind];
  const { width, height } = size;
  useEffect(() => {
    const context = canvas.current!.getContext("2d")!;
    const size = { width, height };
    if (canvas.current!.width !== width || canvas.current!.height !== height) Object.assign(canvas.current!, size);
    context.clearRect(0, 0, width, height);
    if (backdrop === "color") {
      context.fillStyle = color;
      context.fillRect(0, 0, width, height);
    } else if (picture && photoPlace) {
      const box = photoBox(photoPlace, picture, size);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(picture, box.x, box.y, box.width, box.height);
    } else if (backdrop !== "clear" && backdrop !== "own" && backdrop !== "upload") scenery?.[backdrop](context, size);
    const figure = bounds(sticker);
    const box = spriteBox({ x, y, times }, figure, size);
    context.imageSmoothingEnabled = false;
    context.drawImage(paint(document.createElement("canvas"), sticker), figure.x, figure.y, figure.width, figure.height, box.x, box.y, box.width, box.height);

    // The file follows once the hand rests.
    let gone = false;
    let url: string | undefined;
    const timer = setTimeout(() => {
      canvas.current?.toBlob((blob) => {
        if (gone || !blob) return;
        const png = new File([blob], "spritebooth-scene.png", { type: "image/png" });
        url = URL.createObjectURL(png);
        setFile({ png, pngUrl: url });
      });
    }, 250);
    return () => {
      gone = true;
      clearTimeout(timer);
      setFile(undefined);
      if (url) URL.revokeObjectURL(url);
    };
  }, [sticker, scenery, backdrop, color, picture, photoPlace, x, y, times, width, height]);

  /** From the window's pixels to the picture's. */
  const perPixel = () => width / canvas.current!.getBoundingClientRect().width;

  function press(event: PointerEvent) {
    canvas.current!.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size > 1) return;
    const frame = canvas.current!.getBoundingClientRect();
    const box = spriteBox(place, figure, size);
    const room = 12 * perPixel(); // for a finger, beside a small sprite
    const [px, py] = [(event.clientX - frame.left) * perPixel(), (event.clientY - frame.top) * perPixel()];
    const onSprite = px > box.x - room && px < box.x + box.width + room && py > box.y - room && py < box.y + box.height + room;
    held.current = { what: picture && !onSprite ? "photo" : "sprite", times: place.times };
  }

  function move(event: PointerEvent) {
    if (!held.current || !fingers.current.has(event.pointerId)) return;
    const before = grip([...fingers.current.values()]);
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = grip([...fingers.current.values()]);
    const spread = before.apart && now.apart ? now.apart / before.apart : 1;
    const by = { x: (now.x - before.x) * perPixel(), y: (now.y - before.y) * perPixel() };
    if (held.current.what === "photo") return change("photo", { ...by, times: spread, around: fromMiddle(now) });
    held.current.times *= spread; // the sprite goes in whole steps, the fingers don't
    change("sprite", { ...by, times: held.current.times });
  }

  function lift(event: PointerEvent) {
    fingers.current.delete(event.pointerId);
    if (!fingers.current.size) held.current = undefined;
  }

  function fromMiddle(at: { x: number; y: number }) {
    const frame = canvas.current!.getBoundingClientRect();
    return { x: (at.x - frame.left - frame.width / 2) * perPixel(), y: (at.y - frame.top - frame.height / 2) * perPixel() };
  }

  /** The arrow keys move the sprite, and with Shift the photo. */
  function type(event: KeyboardEvent) {
    if (event.key === "Escape") return onClose();
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way || event.target !== canvas.current) return;
    event.preventDefault();
    change(event.shiftKey ? "photo" : "sprite", { x: way[0] * (width / 50), y: way[1] * (width / 50) });
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = ""; // so picking the same file again still counts as a change
    if (!chosen) return;
    const url = URL.createObjectURL(chosen);
    const picture = await read(url);
    URL.revokeObjectURL(url);
    setUnread(!picture);
    if (picture) onArrange((now) => ({ ...now, backdrop: "upload", photos: { ...now.photos, upload: picture }, places: { ...now.places, upload: WHOLE } }));
  }

  const scale = (name: string, what: "sprite" | "photo", less: number, more: number) => (
    <>
      <button type="button" aria-label={`Smaller ${name}`} disabled={what === "photo" && !picture} onClick={() => change(what, { times: less })}>
        <Icon name="less" className={styles.sign} />
      </button>
      <button type="button" aria-label={`Larger ${name}`} disabled={what === "photo" && !picture} onClick={() => change(what, { times: more })}>
        <Icon name="more" className={styles.sign} />
      </button>
    </>
  );

  return (
    <div className={styles.editor} onKeyDown={type}>
      <Cabinet
        head={
          <div className={styles.head}>
            <button type="button" className={styles.arrow} aria-label="Background before" onClick={() => step(-1)}>
              <Icon name="left" className={styles.sign} />
            </button>
            <div className={styles.lamps} aria-hidden="true">
              {stops.map((one) => (
                <span key={one} data-lit={one === backdrop} />
              ))}
            </div>
            <button type="button" className={styles.arrow} aria-label="Next background" onClick={() => step(1)}>
              <Icon name="right" className={styles.sign} />
            </button>
          </div>
        }
        screen={
          <div data-screen className={`${machine.screen} ${styles.screen}`}>
            <canvas
              ref={canvas}
              tabIndex={0}
              role="img"
              aria-label="Your picture. The arrow keys move the sprite, with Shift the photo."
              className={styles.picture}
              data-clear={backdrop === "clear"}
              style={{ "--shape": width / height } as CSSProperties}
              onPointerDown={press}
              onPointerMove={move}
              onPointerUp={lift}
              onPointerCancel={lift}
            />
            <div className={machine.options}>
              <div className={machine.choice} role="group" aria-label="Sprite">
                <span aria-hidden="true">Sprite</span>
                {scale("sprite", "sprite", place.times - 1, place.times + 1)}
              </div>
              {backdrop === "color" ? (
                <div className={styles.colors} role="group" aria-label="Color">
                  {COLORS.map((one, i) => (
                    <button key={one} type="button" aria-label={`Color ${i + 1}`} aria-pressed={one === color} style={{ background: one }} onClick={() => arrange({ color: one })} />
                  ))}
                  <input type="color" aria-label="Any color" value={color} onChange={(event) => arrange({ color: event.target.value })} />
                </div>
              ) : (
                <div className={machine.choice} role="group" aria-label="Photo" data-words="true">
                  <span aria-hidden="true">Photo</span>
                  {scale("photo", "photo", 1 / PHOTO_STEP, PHOTO_STEP)}
                  <button type="button" className={styles.upload} onClick={() => picker.current?.click()}>
                    Upload
                  </button>
                </div>
              )}
            </div>
            <input ref={picker} type="file" accept="image/*" hidden aria-label="Upload a photo" onChange={upload} />
          </div>
        }
        keys={
          <div className={`${machine.keys} ${machine.saves} ${styles.keys}`}>
            <button type="button" className={`${machine.key} ${styles.plain}`} aria-label="Back to the sprite" title="Back" onClick={onClose}>
              <Icon name="close" className={machine.icon} />
            </button>
            <a href={file?.pngUrl ?? "#"} download={file?.png.name} className={machine.key} aria-disabled={!file} onClick={(event) => (file ? save(event, file) : event.preventDefault())}>
              <Icon name="save" className={machine.icon} />
              Save PNG
            </a>
            <button type="button" className={`${machine.key} ${styles.plain}`} aria-label="Share" title="Share" data-copied={shared === "copied"} onClick={() => file && share(file)}>
              <Icon name="share" className={machine.icon} />
            </button>
          </div>
        }
      >
        <div className={machine.unseen} aria-live="polite">
          {shared === "copied" ? "Copied" : NAMES[backdrop]}
        </div>
        <div role="alert">{shared === "failed" ? SHARING_FAILED : unread ? NOT_A_PHOTO : null}</div>
      </Cabinet>
    </div>
  );
}

/** Between the fingers, and how far apart they are. 0 for a single one. */
function grip(all: { x: number; y: number }[]) {
  const [one, two = one] = all;
  return { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2, apart: Math.hypot(one.x - two.x, one.y - two.y) };
}

const LARGEST = 2400;
/** A photo as a canvas, no larger than the picture can use, so that moving it stays smooth. */
async function read(url: string): Promise<HTMLCanvasElement | undefined> {
  const picture = await load(url);
  if (!picture?.naturalWidth) return;
  const times = Math.min(1, LARGEST / Math.max(picture.naturalWidth, picture.naturalHeight));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(picture.naturalWidth * times), height: Math.round(picture.naturalHeight * times) });
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const found = new WeakMap<Pixels, { x: number; y: number; width: number; height: number }>();
/** The part of the sticker that isn't clear. A person takes about half of their canvas. */
function bounds(sticker: Pixels) {
  const known = found.get(sticker);
  if (known) return known;
  let [left, top, right, bottom] = [sticker.width, sticker.height, 0, 0];
  for (let i = 0; i < sticker.width * sticker.height; i++) {
    if (!sticker.data[i * 4 + 3]) continue;
    const [x, y] = [i % sticker.width, Math.floor(i / sticker.width)];
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
  }
  const box = { x: left, y: top, width: right - left, height: bottom - top };
  found.set(sticker, box);
  return box;
}
