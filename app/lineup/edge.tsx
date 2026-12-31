"use client";

import { type CSSProperties, useEffect, useState } from "react";
import type { Look } from "@/lib/look";
import { grow } from "@/lib/sticker";
import styles from "./edge.module.css";

/** The borders drawn so far, so that a sprite on the next page is there from its first frame on. */
const outlines = new Map<string, { url: string; width: number }>();

/** What lies behind a sprite: a border like a cut-out sticker's, a hard shadow, or both. The sprite comes after it in the same parent, and stays hidden until the border is there, so that both show at once. `later` is for a parent that isn't ready to load the sprite. A parent sets `--art`, the size of one of the sprite's pixels, and how many it has (`sized`). */
export function Edge({ sprite, look: { sticker, stickerWidth, shadow }, color = "#ffffff", later }: { sprite: string; look: Look; color?: string; later?: boolean }) {
  const name = `${stickerWidth} ${color} ${sprite}`;
  const [edge, setEdge] = useState(() => (sticker && !later ? outlines.get(name) : undefined));
  const [failed, setFailed] = useState(false); // then the sprite shows without a border
  const [drawn, setDrawn] = useState(!!edge); // a browser can take a frame or more to show even a data URL

  useEffect(() => {
    if (!sticker || later) return;
    let gone = false;
    const picture = new Image();
    picture.onload = () => {
      if (gone) return;
      const made = { url: outline(picture, stickerWidth, color).toDataURL(), width: stickerWidth };
      outlines.set(name, made);
      setEdge(made);
    };
    picture.onerror = () => !gone && setFailed(true);
    picture.src = sprite;
    return () => {
      gone = true;
    };
  }, [name, sprite, sticker, stickerWidth, color, later]);

  // Without a border, a second copy of the sprite casts the shadow.
  const behind = sticker ? edge : shadow && !later ? { url: sprite, width: 0 } : undefined;
  if (!behind) return (sticker || shadow) && !failed ? <i className={styles.waits} /> : null;
  const show = () => setDrawn(true);
  // eslint-disable-next-line @next/next/no-img-element -- a data URL, or the sprite itself
  return <img src={behind.url} alt="" ref={(img) => void (img?.complete && show())} onLoad={show} onError={show} className={`${styles.edge} ${drawn ? "" : styles.waits}`} data-shadow={shadow} style={{ "--edge": behind.width } as CSSProperties} />;
}

/** The sprite's shape in one color, `width` pixels larger on every side. */
function outline(picture: HTMLImageElement, width: number, color: string): HTMLCanvasElement {
  const size = { width: picture.naturalWidth, height: picture.naturalHeight };
  const [wide, high] = [size.width + 2 * width, size.height + 2 * width];
  const context = Object.assign(document.createElement("canvas"), { width: wide, height: high }).getContext("2d")!;
  context.drawImage(picture, 0, 0);
  const { data } = context.getImageData(0, 0, size.width, size.height);
  context.clearRect(0, 0, wide, high);
  context.fillStyle = color;
  grow((x, y) => data[(y * size.width + x) * 4 + 3] > 127, size, width).forEach((on, i) => on && context.fillRect(i % wide, Math.floor(i / wide), 1, 1));
  return context.canvas;
}
