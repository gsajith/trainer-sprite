"use client";

import { useEffect, useRef } from "react";
import type { Palette } from "@/lib/pixel";
import styles from "./pixel.module.css";

type Props = {
  colors: Palette;
  night: boolean;
  /** CSS pixels for one drawn pixel, a whole number. */
  size: number;
  /** Whether it is the small picture on the card: no fence, no trees, nothing moves. */
  small?: boolean;
};

/** Sky, trees, a fence and a path, drawn pixel by pixel to fill its parent. The path runs where `data-ground` stands. */
export function Scene({ colors, night, size, small = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current!;
    const parent = element.parentElement!;
    let drift = 0;
    const paint = () => {
      const box = parent.getBoundingClientRect();
      const width = Math.ceil(box.width / size);
      const height = Math.ceil(box.height / size);
      const feet = parent.querySelector("[data-ground]")?.getBoundingClientRect().bottom ?? box.bottom - 9 * size;
      if (element.width !== width || element.height !== height) Object.assign(element, { width, height });
      element.style.width = `${width * size}px`;
      element.style.height = `${height * size}px`;
      draw(element.getContext("2d")!, width, height, Math.round((feet - box.top) / size), colors, night, small, drift);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(parent);
    const still = small || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = still ? undefined : setInterval(() => (drift++, paint()), 700);
    return () => {
      observer.disconnect();
      clearInterval(timer);
    };
  }, [colors, night, size, small]);

  return <canvas ref={canvas} className={styles.scene} aria-hidden="true" />;
}

/** The same numbers every time, so nothing in the scene jumps between two paintings. */
function random(seed: number) {
  let state = seed;
  return () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
}

function draw(context: CanvasRenderingContext2D, width: number, height: number, feet: number, c: Palette, night: boolean, small: boolean, drift: number) {
  const box = (color: string, x: number, y: number, w = 1, h = 1) => {
    context.fillStyle = color;
    context.fillRect(Math.round(x), Math.round(y), w, h);
  };
  /** A disc in rows of whole pixels. */
  const disc = (color: string, x: number, y: number, r: number, bottom = r) => {
    for (let dy = -r; dy <= bottom; dy++) {
      const half = Math.floor(Math.sqrt(r * r - dy * dy + r * 0.8));
      box(color, x - half, y + dy, half * 2 + 1);
    }
  };
  const path = feet - (small ? 7 : 11);
  const field = small ? path - 8 : path - 19;

  // Sky in three flat steps, lighter toward the ground.
  box(c.skyHigh, 0, 0, width, height);
  box(c.sky, 0, field * 0.3, width, height);
  box(c.skyLow, 0, field * 0.72, width, height);

  if (night) {
    const next = random(7);
    for (let i = 0; i < width / 6; i++) {
      const [x, y, big] = [next() * width, next() * field * 0.8, next() > 0.8];
      if ((i + drift) % 9 === 0 && !small) continue; // a twinkle
      box(c.sand, x, y);
      if (big) {
        box(c.soft, x - 1, y);
        box(c.soft, x + 1, y);
        box(c.soft, x, y - 1);
        box(c.soft, x, y + 1);
      }
    }
  }

  if (!small) {
    const cloud = (x: number, y: number, s: number) => {
      const at = ((x + Math.floor(drift / 2)) % (width + 70)) - 35;
      const puffs = [[-11, 1, 5], [-3, -3, 8], [8, -1, 6], [15, 2, 4]].map(([dx, dy, r]) => [at + dx * s, y + dy * s, Math.round(r * s)]);
      const base = Math.round(y + 5 * s);
      for (const [px, py, r] of puffs) disc(night ? c.skyLow : c.sky, px + 1, py + 2, r, base - Math.round(py) - 1);
      for (const [px, py, r] of puffs) disc(c.cloud, px, py, r, base - Math.round(py) - 2);
    };
    cloud(width * 0.2 + 20, field * 0.13 + 14, 1);
    cloud(width * 0.95, field * 0.42, 0.8);
    cloud(width * 0.55, field * 0.66, 0.7);

    // Far trees, then near ones, each lit from the top left.
    const next = random(21);
    for (let x = -4; x < width + 12; x += 9 + next() * 7) disc(c.leafDeep, x, field - 7 - next() * 5, 9);
    for (let x = 2; x < width + 14; x += 15 + next() * 9) {
      const r = 8 + Math.floor(next() * 4);
      disc(c.leafDark, x, field - 3, r);
      disc(c.leaf, x - 2, field - 5, r - 4);
      box(c.leafLight, x - 5, field - 3 - r + 3, 3);
      box(c.leafLight, x - 6, field - 3 - r + 4, 2);
    }
  } else {
    for (let x = 0; x < width + 8; x += 13) disc(c.leafDark, x, field + 1, 6);
  }

  box(c.leaf, 0, field, width, height);
  box(c.leafLight, 0, field, width, 2);

  if (!small) {
    // A fence of pale wood, with its shaded side to the right.
    for (const y of [field + 3, field + 9]) {
      box(c.fold, 0, y, width, 2);
      box(c.sandDark, 0, y + 2, width);
    }
    for (let x = 5; x < width; x += 15) {
      box(c.leafDark, x + 1, field + 15, 5);
      box(c.cloud, x, field - 1, 4, 16);
      box(c.fold, x + 3, field - 1, 1, 16);
      box(c.cloud, x + 1, field - 2, 2);
    }
  }

  // The path, with grass that hangs over its edges.
  const depth = small ? 5 : 16;
  box(c.sand, 0, path, width, depth);
  box(c.sandDark, 0, path + depth, width, 1);
  const edge = random(5);
  for (let x = 0; x < width; ) {
    const w = 2 + Math.floor(edge() * 5);
    box(c.leaf, x, path, w, edge() > 0.5 ? 2 : 1);
    if (edge() > 0.5) box(c.leaf, x, path + depth - 1, w, 2);
    x += w + 1;
  }
  const stone = random(11);
  for (let i = 0; i < width / 11; i++) box(c.sandDark, stone() * width, path + 4 + stone() * (depth - 6), 2);

  // Tufts and flowers on what grass is left.
  const plant = random(33);
  for (let i = 0; i < ((height - path - depth) * width) / 210; i++) {
    const [x, y, kind] = [plant() * width, path + depth + 5 + plant() * (height - path - depth), plant()];
    if (kind < 0.72) {
      const color = kind < 0.4 ? c.leafDark : c.leafLight;
      box(color, x, y, 1, 2);
      box(color, x + 2, y - 1, 1, 3);
      box(color, x + 4, y, 1, 2);
    } else {
      const petal = kind < 0.86 ? c.cloud : c.coral;
      box(petal, x, y - 1);
      box(petal, x - 1, y);
      box(petal, x + 1, y);
      box(petal, x, y + 1);
      box(c.sand, x, y);
      box(c.leafDark, x, y + 2, 1, 2);
    }
  }

  if (night && !small) {
    const fly = random(3);
    for (let i = 0; i < 9; i++) {
      const [x, y] = [fly() * width, field - 14 + fly() * 40];
      if ((i + drift) % 3) box("#ffe9a3", x + ((drift + i) % 4), y - ((drift + i) % 3));
    }
  }
}
