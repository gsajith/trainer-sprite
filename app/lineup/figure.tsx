"use client";

import { useEffect, useRef, useState } from "react";
import type { Look } from "@/lib/look";
import { type Size, sized, spriteSize } from "@/lib/sprite-size";
import { Edge } from "./edge";

const CELL = 5;

// A plain standing figure, in cells of 5 sprite pixels. It holds the place of a sprite that isn't there yet.
const FIGURE = [
  "......####......",
  ".....######.....",
  ".....######.....",
  ".....######.....",
  "......####......",
  "......####......",
  ".....######.....",
  "....########....",
  "....########....",
  "....########....",
  "....########....",
  ".....######.....",
  ".....######.....",
  ".....##..##.....",
  ".....##..##.....",
  "....###..###....",
];
const SIDE = FIGURE.length * CELL;
/** How large the figure is until its sprite is there. */
export const PLACEHOLDER: Size = { width: SIDE, height: SIDE };
const COLORS = ["#4a3a94", "#7766c9", "#e8577e", "#f0b45c", "#5b7fb0", "#ffffff"];

type Props = {
  /** Without one, the figure is a flat shape, or moving blocks while `busy`. */
  sprite?: string;
  busy?: boolean;
  /** Its colors fill the blocks. Gone after a reload, because the site never stores it. */
  photo?: string;
  look: Look;
  edgeColor?: string;
};

/** The place of the visitor's sprite: a flat figure, then blocks that move while it is drawn, then the sprite. */
export function Figure({ sprite, busy = false, photo, look, edgeColor }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const waited = useRef(false);
  const [shown, setShown] = useState(sprite); // there from the start, so nothing to wait for
  const { waiting, tick, loop, block, blockColors, reveal } = look;

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let gone = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    async function run(context: CanvasRenderingContext2D) {
      if (sprite) {
        const picture = await load(sprite);
        if (picture && waited.current && !still) await swapIn(context, picture, reveal, () => gone);
        if (!gone) setShown(sprite);
        return;
      }
      fit(context, PLACEHOLDER);
      if (!busy) return draw(context, null);
      waited.current = true;
      const source = photo && blockColors === "photo" ? await load(photo) : null;
      if (gone) return;
      const blocks = SIDE / block;
      const colors = source ? sample(source, blocks) : COLORS;
      const any = () => colors[Math.floor(Math.random() * colors.length)];
      const steps = Math.max(1, Math.round(loop / tick));
      let grid = Array.from({ length: blocks * blocks }, any);
      let turn = 0;
      const step = () => {
        if (waiting === "shuffle") for (let i = 0; i < grid.length / 12; i++) grid[Math.floor(Math.random() * grid.length)] = any();
        if (waiting === "rain") grid = [...Array.from({ length: blocks }, any), ...grid.slice(0, -blocks)];
        // Up from the feet, then once more. The empty part keeps the flat figure.
        const top = waiting === "build" && !still ? blocks - Math.ceil(((turn++ % steps) / steps) * (blocks + 1)) : 0;
        draw(context, grid, block, top);
      };
      step();
      if (!still) timer = setInterval(step, tick);
    }
    run(context);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [sprite, busy, photo, waiting, tick, loop, block, blockColors, reveal]);

  if (sprite && shown === sprite) {
    const { width, height } = spriteSize(sprite);
    return (
      <>
        <Edge sprite={sprite} look={look} color={edgeColor} />
        {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
        <img src={sprite} alt="Trainer sprite" width={width} height={height} />
      </>
    );
  }
  return <canvas ref={canvas} {...PLACEHOLDER} style={sized(PLACEHOLDER)} aria-hidden="true" />;
}

export const load = (url: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const picture = new Image();
    picture.onload = () => resolve(picture);
    picture.onerror = () => resolve(null);
    picture.src = url;
  });

/** The photo's own colors, one for each block. */
function sample(photo: HTMLImageElement, blocks: number): string[] {
  const small = Object.assign(document.createElement("canvas"), { width: blocks, height: blocks }).getContext("2d")!;
  small.drawImage(photo, 0, 0, blocks, blocks);
  const { data } = small.getImageData(0, 0, blocks, blocks);
  return Array.from({ length: blocks * blocks }, (_, i) => `rgb(${data[i * 4]} ${data[i * 4 + 1]} ${data[i * 4 + 2]})`);
}

/** Gives the canvas another size. What was on it keeps its feet on the ground, in the middle. */
function fit(context: CanvasRenderingContext2D, { width, height }: Size) {
  const { canvas } = context;
  const { width: wide, height: high } = canvas;
  if (wide === width && high === height) return;
  const before = context.getImageData(0, 0, wide, high);
  Object.assign(canvas, { width, height });
  Object.entries(sized({ width, height })).forEach(([name, value]) => canvas.style.setProperty(name, String(value)));
  context.putImageData(before, Math.floor((width - wide) / 2), height - high);
}

/** The figure, filled with the grid's colors from row `top` down, and flat above it. */
function draw(context: CanvasRenderingContext2D, grid: string[] | null, block = CELL, top = 0) {
  context.globalCompositeOperation = "source-over";
  context.clearRect(0, 0, SIDE, SIDE);
  context.fillStyle = getComputedStyle(context.canvas).color;
  FIGURE.forEach((row, y) => [...row].forEach((cell, x) => cell === "#" && context.fillRect(x * CELL, y * CELL, CELL, CELL)));
  if (!grid) return;
  context.globalCompositeOperation = "source-atop"; // only where the figure is
  const blocks = SIDE / block;
  for (let y = top; y < blocks; y++)
    for (let x = 0; x < blocks; x++) {
      context.fillStyle = grid[y * blocks + x];
      context.fillRect(x * block, y * block, block, block);
    }
  context.globalCompositeOperation = "source-over";
}

/** Trades the blocks for the sprite, a few at a time in a random order. */
async function swapIn(context: CanvasRenderingContext2D, sprite: HTMLImageElement, time: number, gone: () => boolean) {
  const size = { width: sprite.naturalWidth, height: sprite.naturalHeight };
  fit(context, size);
  const across = Math.ceil(size.width / CELL);
  const spots = Array.from({ length: across * Math.ceil(size.height / CELL) }, (_, i) => i).sort(() => Math.random() - 0.5);
  const frames = Math.max(1, Math.round(time / 50));
  for (let frame = 0; frame < frames && !gone(); frame++) {
    for (const spot of spots.slice((frame * spots.length) / frames, ((frame + 1) * spots.length) / frames)) {
      const [x, y] = [(spot % across) * CELL, Math.floor(spot / across) * CELL];
      context.clearRect(x, y, CELL, CELL);
      context.drawImage(sprite, x, y, CELL, CELL, x, y, CELL, CELL);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
