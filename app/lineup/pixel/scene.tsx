"use client";

import { useEffect, useRef } from "react";
import type { Look } from "@/lib/look";
import type { Palette } from "@/lib/pixel";
import styles from "./pixel.module.css";

/** Rows above the feet and below them. The page's own color goes on above, and nothing shows below. */
const [UP, DOWN] = [420, 640];

/** Everything that moves here does so on one slow beat, in milliseconds. */
const BEAT = 700;
/** How bright a twinkling star is on each beat of its turn. For the rest of the turn it stays still. */
const TWINKLE = [0.8, 0.6, 0.6, 0.6, 0.8];
const TURN = 9;

type Area = { left: number; right: number; top: number; bottom: number };
/** Count and light in parts of 1. Stars keep out of the `quiet` areas and stay above the row. */
type Stars = { count: number; light: number; twinkle: number; top: number; bottom: number; quiet: Area[] };
type Props = {
  colors: Palette;
  night: boolean;
  size: number;
  look: Pick<Look, "stars" | "starlight" | "twinkle">;
  /** Changes with the headline and the layout, so that the stars make room for them at once. */
  state: string;
};

/** Sky, trees, a fence, a path and grass, hung on the feet of the row, so it moves with them. `size` is CSS pixels for one drawn pixel. */
export function Scene({ colors, night, size, look: { stars, starlight, twinkle }, state }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const beat = useRef(0);

  useEffect(() => {
    const element = canvas.current!;
    const land = element.parentElement!;
    const page = land.parentElement!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const paint = () => {
      const width = Math.ceil(land.clientWidth / size);
      if (element.width !== width || element.height !== UP + DOWN) Object.assign(element, { width, height: UP + DOWN });
      element.style.width = `${width * size}px`;
      element.style.height = `${(UP + DOWN) * size}px`;
      element.style.top = `${-UP * size}px`;
      // In drawn pixels of this canvas.
      const y = (part: Element) => {
        const [box, { top }] = [part.getBoundingClientRect(), element.getBoundingClientRect()];
        return { top: (box.top - top) / size - 8, bottom: (box.bottom - top) / size + 8 };
      };
      const row = page.querySelector("[data-left]")!.parentElement!;
      draw(element.getContext("2d")!, width, colors, night, beat.current, {
        count: stars / 100,
        light: starlight / 100,
        twinkle: still ? 0 : twinkle,
        top: y(page).top + 8,
        bottom: y(row).top,
        quiet: [
          { left: -1, right: width + 1, ...y(page.querySelector("h1")!) },
          { left: -1, right: 72, ...y(page.querySelector("header")!) }, // the name
        ],
      });
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(page);
    document.fonts.ready.then(paint);
    const timer = still ? undefined : setInterval(() => (beat.current++, paint()), BEAT);
    return () => {
      observer.disconnect();
      clearInterval(timer);
    };
  }, [colors, night, size, stars, starlight, twinkle, state]);

  return (
    <div className={styles.land} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}

/** A solid color from the sky's own up to a bright star's, by way of two more of the palette. */
function starColor(light: number, back: string, c: Palette): string {
  const steps: [number, string][] = [[0, back], [0.45, c.sand], [0.7, c.soft], [1, c.coin]];
  const at = Math.min(light, 1);
  const up = Math.max(1, steps.findIndex(([value]) => value >= at));
  const [[from, a], [to, b]] = [steps[up - 1], steps[up]];
  const part = (i: number) => {
    const [low, high] = [a, b].map((color) => parseInt(color.slice(i, i + 2), 16));
    return Math.round(low + ((high - low) * (at - from)) / (to - from));
  };
  return `rgb(${part(1)} ${part(3)} ${part(5)})`;
}

/** The same numbers every time, so nothing in the scene jumps between two paintings. */
function random(seed: number) {
  let state = seed;
  return () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646;
}

function draw(context: CanvasRenderingContext2D, width: number, c: Palette, night: boolean, beat: number, sky: Stars) {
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
  const height = UP + DOWN;
  const path = UP - 11;
  const field = path - 19;

  // Sky in flat steps, lighter toward the ground.
  box(c.skyHigh, 0, 0, width, field);
  box(c.sky, 0, field - 136, width, 136);
  box(c.skyLow, 0, field - 54, width, 54);

  if (night) {
    const next = random(7);
    const all = Array.from({ length: Math.floor((width * field) / 1100) }, () => ({ x: Math.round(next() * width), y: Math.round(next() * (field - 40)), big: next() > 0.8 })).filter(({ y }) => y > sky.top && y < sky.bottom);
    const free = all.filter(({ x, y }) => !sky.quiet.some((a) => x > a.left && x < a.right && y > a.top && y < a.bottom));
    const stars = free.slice(0, Math.round(all.length * sky.count));
    // Each of the few has its own turn, begun at another beat, and moves on to another star after it.
    const twinkling = new Map<object, number>();
    for (let i = 0; i < Math.min(sky.twinkle, stars.length); i++) {
      const at = beat + Math.round((i * TURN) / sky.twinkle);
      const pick = random(1 + i * 7919 + Math.floor(at / TURN) * 104729);
      pick(); // the first number after a small seed is always small
      const star = stars[Math.floor(pick() * stars.length)];
      if (TWINKLE[at % TURN]) twinkling.set(star, TWINKLE[at % TURN]);
    }
    for (const star of stars) {
      const { x, y, big } = star;
      const back = y < field - 136 ? c.skyHigh : c.sky;
      const light = sky.light * (twinkling.get(star) ?? 1);
      if (big) {
        const arm = starColor(light * 0.7, back, c);
        box(arm, x - 1, y, 3);
        box(arm, x, y - 1, 1, 3);
      }
      box(starColor(big ? light * 1.5 : light, back, c), x, y);
    }
  }

  const cloud = (x: number, up: number, s: number) => {
    const y = field - up;
    const at = ((x + Math.floor(beat / 4)) % (width + 70)) - 35;
    const puffs = [[-11, 1, 5], [-3, -3, 8], [8, -1, 6], [15, 2, 4]].map(([dx, dy, r]) => [at + dx * s, y + dy * s, Math.round(r * s)]);
    const base = Math.round(y + 5 * s);
    for (const [px, py, r] of puffs) disc(night ? c.fold : c.sky, px + 1, py + 2, r, base - Math.round(py) - 1);
    for (const [px, py, r] of puffs) disc(c.cloud, px, py, r, base - Math.round(py) - 2);
  };
  cloud(width * 0.2 + 20, 168, 1);
  cloud(width * 0.95, 120, 0.8);
  cloud(width * 0.55, 70, 0.7);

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

  box(c.leaf, 0, field, width, height - field);
  box(c.leafLight, 0, field, width, 2);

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

  // The path, with grass that hangs over its edges.
  const depth = 16;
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

  // Tufts and flowers, from the path down.
  const plant = random(33);
  const lawn = height - path - depth;
  for (let i = 0; i < (lawn * width) / 210; i++) {
    const [x, y, kind] = [plant() * width, path + depth + 5 + plant() * lawn, plant()];
    if (kind < 0.72) {
      const color = kind < 0.4 ? c.leafDark : c.leafLight;
      box(color, x, y, 1, 2);
      box(color, x + 2, y - 1, 1, 3);
      box(color, x + 4, y, 1, 2);
    } else {
      const petal = kind < 0.86 ? c.cloud : c.flower;
      box(petal, x, y - 1);
      box(petal, x - 1, y);
      box(petal, x + 1, y);
      box(petal, x, y + 1);
      box(c.coin, x, y);
      box(c.leafDark, x, y + 2, 1, 2);
    }
  }
}
