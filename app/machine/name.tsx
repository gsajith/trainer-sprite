"use client";

import { useLayoutEffect, useRef, useState } from "react";
import styles from "./output.module.css";

const LARGEST = 14;
const SPLIT = 11; // the largest for a name in two lines, which stand below another one
const SMALLEST = 8;

/** A name in one line or two, whichever lets its letters be larger. One that is too long at the smallest size is cut in its middle. `wide` says how wide a text is at a size of 1. */
export function fitName(name: string, room: number, wide: (text: string) => number): { size: number; lines: string[] } {
  const words = name.split(" ");
  const ways = words.map((_, i) => (i ? [words.slice(0, i).join(" "), words.slice(i).join(" ")] : [name]));
  const sizeOf = (lines: string[]) => Math.min(lines.length > 1 ? SPLIT : LARGEST, room / Math.max(...lines.map(wide)));
  const lines = ways.reduce((best, way) => (sizeOf(way) > sizeOf(best) ? way : best));
  if (sizeOf(lines) >= SMALLEST) return { size: sizeOf(lines), lines };
  const fits = (text: string) => wide(text) * SMALLEST <= room;
  const cut = lines.map((line, i) => {
    if (fits(line)) return line;
    let kept = line;
    const shown = () => (i ? `…${kept.trimStart()}` : `${kept.trimEnd()}…`);
    while (kept.length > 1 && !fits(shown())) kept = i ? kept.slice(1) : kept.slice(0, -1);
    return shown();
  });
  return { size: SMALLEST, lines: cut };
}

/** What the size slider is for, below its word: the sprite, the photo or a creature's name. */
export function Name({ children: name }: { children: string }) {
  const label = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<ReturnType<typeof fitName>>({ size: LARGEST, lines: [name] });
  useLayoutEffect(() => {
    const context = document.createElement("canvas").getContext("2d")!;
    context.font = `800 100px ${getComputedStyle(label.current!).fontFamily}`;
    // The letters are capitals and stand 0.02em apart, as in the CSS.
    setFit(fitName(name, label.current!.clientWidth, (text) => context.measureText(text.toUpperCase()).width / 100 + text.length * 0.02));
  }, [name]);
  return (
    <span ref={label} aria-hidden="true" className={styles.name}>
      <span style={{ fontSize: fit.lines.length > 1 ? 12 : LARGEST }}>Scale</span>
      {fit.lines.map((line) => (
        <span key={line} style={{ fontSize: fit.size }}>
          {line}
        </span>
      ))}
    </span>
  );
}
