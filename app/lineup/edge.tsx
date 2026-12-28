"use client";

import { type CSSProperties, useEffect, useState } from "react";
import type { Look } from "@/lib/look";
import { grow } from "@/lib/sticker";
import styles from "./edge.module.css";

/** What lies behind a sprite: a border like a cut-out sticker's, a hard shadow, or both. A parent sets `--art`, the size of one of the sprite's pixels, and how many it has (`sized`). */
export function Edge({ sprite, look: { sticker, stickerWidth, shadow }, color = "#ffffff" }: { sprite: string; look: Look; color?: string }) {
  const [edge, setEdge] = useState<{ url: string; width: number }>();

  useEffect(() => {
    if (!sticker) return;
    let gone = false;
    const picture = new Image();
    picture.onload = () => !gone && setEdge({ url: outline(picture, stickerWidth, color).toDataURL(), width: stickerWidth });
    picture.src = sprite;
    return () => {
      gone = true;
    };
  }, [sprite, sticker, stickerWidth, color]);

  // Without a border, a second copy of the sprite casts the shadow.
  const behind = sticker ? edge : shadow ? { url: sprite, width: 0 } : undefined;
  if (!behind) return null;
  // eslint-disable-next-line @next/next/no-img-element -- a data URL, or the sprite itself
  return <img src={behind.url} alt="" className={styles.edge} data-shadow={shadow} style={{ "--edge": behind.width } as CSSProperties} />;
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
