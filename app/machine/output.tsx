"use client";

import Link from "next/link";
import { type MouseEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { Box } from "@/lib/jev";
import { isGroup, isLarge, sized, spriteSize } from "@/lib/sprite-size";
import { enlarge, type Pixels, SAVED, sticker, vector } from "@/lib/sticker";
import { load } from "../lineup/figure";
import { useLook } from "../lineup/lineup";
import page from "../lineup/lineup.module.css";
import { Chosen } from "./chosen";
import { Icon } from "./icons";
import { Cabinet, type Sign } from "./machine";
import styles from "./machine.module.css";
import type { Stage } from "./move";

const STROKES = [0, 1, 2, 3];

type Props = {
  sign?: Sign;
  stage?: Stage;
  /** Gone after a reload, because the site never stores it. */
  photo?: string;
  /** Where in the photo the person is, for the part of it that shows. */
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

/** The machine with a finished sprite: the photo beside it, a sticker's stroke and shadow to choose, and the files. */
export function Output({ sign, stage, photo, person, sprite, run, saved, mainKey, onNew, copies, children }: Props) {
  const { swap } = useLook().look;
  const [stroke, setStroke] = useState(1);
  const [shadow, setShadow] = useState(true);
  const [pixels, setPixels] = useState<Pixels>();
  const [files, setFiles] = useState<{ png: File; pngUrl: string; svgUrl: string }>();
  const [shared, setShared] = useState<"copied" | "failed">();
  const preview = useRef<HTMLCanvasElement>(null);
  const busy = useRef(stage === "arrive" ? swap / 2 : 0); // making the files would make the first flip stutter
  const size = spriteSize(sprite);
  const room = 2 * (stroke + (shadow ? 2 : 0));
  const [width, height] = [size.width + room, size.height + room];
  // A group's sprite stands under the photo when it is wider than tall, else beside it. Without a photo it has the full width.
  const place = !isGroup(size) ? undefined : photo && size.width <= size.height ? "beside" : "under";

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

  // The files are ready before a press, because a browser only opens its share sheet or the clipboard right after one.
  useEffect(() => {
    if (!pixels) return;
    let gone = false;
    const urls: string[] = [];
    const address = (blob: Blob) => (urls.push(URL.createObjectURL(blob)), urls.at(-1)!);
    const made = sticker(pixels, stroke, shadow);
    paint(preview.current!, made);
    const timer = setTimeout(() => {
      paint(document.createElement("canvas"), enlarge(made, SAVED)).toBlob((blob) => {
        if (gone || !blob) return;
        const png = new File([blob], "spritebooth.png", { type: "image/png" });
        setFiles({ png, pngUrl: address(png), svgUrl: address(new Blob([vector(made)], { type: "image/svg+xml" })) });
      });
    }, busy.current);
    busy.current = 0;
    return () => {
      gone = true;
      clearTimeout(timer);
      setFiles(undefined);
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [pixels, stroke, shadow]);

  useEffect(() => {
    if (shared !== "copied") return;
    const timer = setTimeout(() => setShared(undefined), 700);
    return () => clearTimeout(timer);
  }, [shared]);

  /** A plain download, but on an iPhone or iPad the share sheet, whose Save Image puts the picture in Photos. */
  async function save(event: MouseEvent, { png, pngUrl }: { png: File; pngUrl: string }) {
    setShared(undefined);
    if (!downloadsToFiles() || !navigator.canShare?.({ files: [png] })) return;
    event.preventDefault();
    try {
      await navigator.share({ files: [png] });
    } catch (error) {
      if (!closedSheet(error)) Object.assign(document.createElement("a"), { href: pngUrl, download: png.name }).click();
    }
  }

  /** Through the device's own share sheet, or onto the clipboard where it has none. */
  async function share({ png }: { png: File }) {
    setShared(undefined);
    try {
      if (!copies && navigator.canShare?.({ files: [png] })) return await navigator.share({ files: [png] });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      setShared("copied");
    } catch (error) {
      if (!closedSheet(error)) setShared("failed");
    }
  }

  return (
    <Cabinet
      sign={sign}
      stage={stage}
      screen={
        <div data-screen className={`${styles.screen} ${styles.result}`} data-place={place} data-large={isLarge(size)} style={sized(size)}>
          <div className={styles.duo}>
            {photo ? (
              <div className={styles.beside}>
                <Chosen photo={photo} person={person} sync />
              </div>
            ) : null}
            <div className={styles.well}>
              <canvas ref={preview} role="img" aria-label="Trainer sprite" style={{ width: `calc(${width} * var(--art))` }} />
            </div>
            {onNew ? (
              <button type="button" className={`${styles.change} ${styles.new}`} onClick={onNew}>
                <span className={styles.chevron} aria-hidden="true">
                  ‹
                </span>
                New photo
              </button>
            ) : null}
          </div>
          <Options stroke={stroke} shadow={shadow} onStroke={setStroke} onShadow={setShadow} />
        </div>
      }
      keys={
        <div className={`${styles.keys} ${styles.saves}`}>
          <a ref={mainKey} href={files?.pngUrl ?? "#"} download="spritebooth.png" className={styles.key} aria-disabled={!files} onClick={(event) => (files ? save(event, files) : event.preventDefault())}>
            <Icon name="save" className={styles.icon} />
            <span>
              Save PNG
              <small>
                {width * SAVED} × {height * SAVED}
              </small>
            </span>
          </a>
          <a href={files?.svgUrl ?? "#"} download="spritebooth.svg" className={`${styles.key} ${styles.light}`} aria-disabled={!files} onClick={(event) => files || event.preventDefault()}>
            <Icon name="save" className={styles.icon} />
            <span>
              Save vector
              <small>Scalable</small>
            </span>
          </a>
          <button type="button" className={`${styles.key} ${styles.light} ${styles.share}`} aria-label="Share" title="Share" data-copied={shared === "copied"} onClick={() => files && share(files)}>
            <Icon name="share" className={styles.icon} />
          </button>
        </div>
      }
    >
      <div className={styles.unseen} aria-live="polite">
        {shared === "copied" ? "Copied" : null}
      </div>
      <div role="alert">{shared === "failed" ? "Sharing didn't work. Save the PNG instead." : null}</div>
      {saved ? <div>You made this one already.</div> : null}
      {children ?? (
        <Link href={`/sprite/${run}`} className={page.quiet}>
          Its page
        </Link>
      )}
    </Cabinet>
  );
}

/** The sticker's stroke and shadow. */
function Options({ stroke, shadow, onStroke, onShadow }: { stroke: number; shadow: boolean; onStroke: (stroke: number) => void; onShadow: (shadow: boolean) => void }) {
  return (
    <div className={styles.options}>
      <Choice name="Outline" options={STROKES.map((width) => [String(width), width])} value={stroke} onChange={onStroke} />
      <Choice name="Shadow" options={[["Off", false], ["On", true]]} value={shadow} onChange={onShadow} />
    </div>
  );
}

/** A row of keys. The chosen one stays pressed in. */
function Choice<T extends number | boolean>({ name, options, value, onChange }: { name: string; options: [string, T][]; value: T; onChange: (value: T) => void }) {
  return (
    <div className={styles.choice} role="group" aria-label={name} data-words={options.length === 2}>
      <span aria-hidden="true">{name}</span>
      {options.map(([label, option]) => (
        <button key={label} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Closed without sharing, or pressed again while it was still open. Neither is a failure. */
const closedSheet = (error: unknown) => error instanceof DOMException && ["AbortError", "InvalidStateError"].includes(error.name);

/** iPhones and iPads put every download in Files, and no page can write to Photos. No feature gives them away, so this reads the browser's name, where an iPad calls itself a Mac. */
const downloadsToFiles = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

function paint(canvas: HTMLCanvasElement, { width, height, data }: Pixels): HTMLCanvasElement {
  Object.assign(canvas, { width, height });
  canvas.getContext("2d")!.putImageData(new ImageData(data, width, height), 0, 0);
  return canvas;
}
