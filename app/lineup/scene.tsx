"use client";

import { useEffect, useRef } from "react";
import type { Look } from "@/lib/look";
import type { Palette } from "@/lib/palette";
import styles from "./lineup.module.css";

/** Rows below the feet, more than any window shows. Above them the scene reaches to the top of the page. */
const DOWN = 640;

/** Everything that moves here does so on one slow beat, in milliseconds. */
const BEAT = 700;
/** How bright a twinkling star is on each beat of its turn. For the rest of the turn it stays still. */
const TWINKLE = [0.8, 0.6, 0.6, 0.6, 0.8];
const TURN = 9;

type Area = { left: number; right: number; top: number; bottom: number };
/** Count and light in parts of 1. No star is in a `quiet` area. */
type Stars = { count: number; light: number; twinkle: number; quiet: Area[] };
type Props = {
  colors: Palette;
  night: boolean;
  size: number;
  look: Pick<Look, "stars" | "starlight" | "twinkle">;
  /** Changes with the headline and the layout, so that the stars make room for them at once. */
  state: string;
  /** Where the feet are, on a page without a row. */
  feet?: string;
};

/** Sky, trees, a fence, a path and grass, hung on the feet of the row, so it moves with them. `size` is CSS pixels for one drawn pixel. */
export function Scene({ colors, night, size, look: { stars, starlight, twinkle }, state, feet }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const beat = useRef(0);

  useEffect(() => {
    const element = canvas.current!;
    const land = element.parentElement!;
    const page = land.parentElement!; // the whole screen
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const paint = () => {
      const width = Math.ceil(land.clientWidth / size);
      const feet = land.getBoundingClientRect();
      const up = Math.ceil((feet.top - page.getBoundingClientRect().top) / size);
      if (element.width !== width || element.height !== up + DOWN) Object.assign(element, { width, height: up + DOWN });
      element.style.width = `${width * size}px`;
      element.style.height = `${(up + DOWN) * size}px`;
      element.style.top = `${-up * size}px`;
      /** Around these parts, in drawn pixels of this canvas. */
      const around = (parts: Iterable<Element | Range>): Area => {
        const boxes = [...parts].map((part) => part.getBoundingClientRect());
        const [x, y] = [(value: number) => (value - feet.left) / size, (value: number) => (value - feet.top) / size + up];
        return { left: x(Math.min(...boxes.map((box) => box.left))) - 12, right: x(Math.max(...boxes.map((box) => box.right))) + 12, top: y(Math.min(...boxes.map((box) => box.top))) - 8, bottom: y(Math.max(...boxes.map((box) => box.bottom))) + 8 };
      };
      const words = document.createRange();
      words.selectNodeContents(page.querySelector("h1")!);
      const quiet = [[...page.querySelectorAll("header > :not([popover])")], [words], [...page.querySelectorAll("img")]].filter((parts) => parts.length).map(around);
      const tall = Math.max(1, page.clientHeight / size / 422); // next to a phone
      draw(element.getContext("2d")!, width, up, tall, colors, night, beat.current, { count: stars / 100, light: starlight / 100, twinkle: still ? 0 : twinkle, quiet });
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
    <div className={styles.land} aria-hidden="true" style={feet ? { position: "absolute", inset: `${feet} 0 auto` } : undefined}>
      <canvas ref={canvas} />
    </div>
  );
}

/** A solid color on the way from one color of the palette to the next. `at` and the steps go from 0 to 1. */
function between(steps: [number, string][], at: number): string {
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

function draw(context: CanvasRenderingContext2D, width: number, up: number, tall: number, c: Palette, night: boolean, beat: number, sky: Stars) {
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
  const height = up + DOWN;
  const path = up - 11;
  const field = path - 19;

  // One sky from the top of the page to the trees, lighter toward the ground, in steps too small to see as edges.
  const skyColor = (y: number) => between([[0, c.skyHigh], [0.7, c.sky], [1, c.skyLow]], Math.floor((Math.max(0, y) / field) * 24) / 24);
  for (let y = 0; y < field; y++) box(skyColor(y), 0, y, width);

  if (night) {
    // In blocks of 200 rows up from the trees, so that a star keeps its place when the sky gets taller.
    const all: { x: number; y: number; big: boolean; order: number }[] = [];
    for (let block = 0; block * 200 < field; block++) {
      const next = random(7 + block * 7919);
      next();
      for (let i = 0; i < (width * 200) / 1100; i++) all.push({ x: Math.round(next() * width), y: field - 28 - Math.round((block + next()) * 200), big: next() > 0.8, order: next() });
    }
    const inside = ({ x, y }: { x: number; y: number }) => sky.quiet.some((a) => x > a.left && x < a.right && y > a.top && y < a.bottom);
    // The share counts what would be in view, so a small sky doesn't lose the ones that made room.
    const seen = all.filter(({ y }) => y > 0);
    const stars = seen.filter((star) => !inside(star)).sort((a, b) => a.order - b.order).slice(0, Math.round(seen.length * sky.count * 0.8));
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
      const light = sky.light * (twinkling.get(star) ?? 1);
      const color = (at: number) => between([[0, skyColor(y)], [0.45, c.sand], [0.7, c.soft], [1, c.coin]], Math.min(at, 1));
      if (big) {
        box(color(light * 0.7), x - 1, y, 3);
        box(color(light * 0.7), x, y - 1, 1, 3);
      }
      box(color(big ? light * 1.5 : light), x, y);
    }
  }

  const cloud = (x: number, over: number, s: number) => {
    const y = field - over * tall;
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
