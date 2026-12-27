"use client";

import { useEffect, useRef, useState } from "react";
import type { Look } from "@/lib/look";
import type { Palette } from "@/lib/pixel";
import { outline } from "../edge";
import { load } from "../figure";
import styles from "./pixel.module.css";

/** The card in drawn pixels, and how many pixels of the saved file each one gets. */
const [WIDTH, HEIGHT, SCALE] = [204, 96, 6];

type Props = { sprite: string; look: Look; colors: Palette; font: string; number: string; made: string; button: string };

/** What the download saves: the sprite beside a name, a number and a date. The preview is the file itself, shown small. */
export function Card({ sprite, look, colors, font, number, made, button }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [name, setName] = useState("");

  useEffect(() => {
    let gone = false;
    Promise.all([load(sprite), document.fonts.load(`17px ${font}`)]).then(([picture]) => {
      if (!gone && picture) draw(canvas.current!.getContext("2d")!, picture, look, colors, font, [name || "Your name", number, made]);
    });
    return () => {
      gone = true;
    };
  }, [sprite, look, colors, font, name, number, made]);

  function save() {
    canvas.current!.toBlob((file) => {
      if (!file) return;
      const href = URL.createObjectURL(file);
      Object.assign(document.createElement("a"), { href, download: "sprite-card.png" }).click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    });
  }

  return (
    <>
      <div className={styles.card}>
        <canvas ref={canvas} width={WIDTH * SCALE} height={HEIGHT * SCALE} style={{ width: WIDTH, height: HEIGHT }} role="img" aria-label="Your card" />
        <label>
          Name
          <input value={name} maxLength={12} autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} />
        </label>
      </div>
      <button type="button" className={styles.primary} onClick={save}>
        {button}
      </button>
    </>
  );
}

function draw(context: CanvasRenderingContext2D, sprite: HTMLImageElement, look: Look, c: Palette, font: string, lines: string[]) {
  const box = (color: string, x: number, y: number, w: number, h: number) => {
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
  };
  /** A box with one stepped pixel off each corner. */
  const panel = (color: string, x: number, y: number, w: number, h: number) => {
    box(color, x + 1, y, w - 2, h);
    box(color, x, y + 1, w, h - 2);
  };
  context.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  context.imageSmoothingEnabled = false;
  context.clearRect(0, 0, WIDTH, HEIGHT);
  panel(c.line, 0, 0, WIDTH, HEIGHT);
  panel(c.paper, 1, 1, WIDTH - 2, HEIGHT - 2);
  panel(c.sky, 4, 4, 88, 88);
  box(c.leaf, 4, 74, 88, 17);
  box(c.leaf, 5, 91, 86, 1);
  const width = look.sticker ? look.stickerWidth : 0;
  if (look.shadow) context.drawImage(outline(sprite, width, "rgb(0 0 0 / 0.4)"), 9 - width, 8 - width);
  if (look.sticker) context.drawImage(outline(sprite, width, c.line === c.text ? c.cloud : c.text), 8 - width, 6 - width);
  context.drawImage(sprite, 8, 6, 80, 80);
  // Half a drawn pixel for one of the font's, whose em is 34 of them.
  context.font = `17px ${font}`;
  context.textBaseline = "alphabetic";
  lines.forEach((line, i) => {
    context.fillStyle = i ? c.soft : c.text;
    context.fillText(line, 98, 20 + i * 18, WIDTH - 102);
  });
  context.fillStyle = c.soft;
  context.textAlign = "right";
  context.fillText("spritebooth.com", WIDTH - 5, HEIGHT - 8, WIDTH - 102);
  context.textAlign = "left";
}
