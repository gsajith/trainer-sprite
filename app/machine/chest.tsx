"use client";

import { useEffect, useRef, useState } from "react";
import { CANVAS, CHEST, chestPainter, FLAT, flight, PILE, type Pose, ROOM, type Spot } from "./chest-art";
import styles from "./chest.module.css";
import { isStill } from "./reshape";

/** Pixels of the page for each cell. A whole number, so every cell is as large as the next on a 1x screen too. */
const ZOOM = 2;

type Lying = Spot & { pose: Pose };
type Flying = { from: Lying; to: Spot; rise: number; start: number };

/** Each press throws one coin out of the chest, until it is empty. `coins` is how many it starts with. */
export function Chest({ coins = PILE.length }: { coins?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [left, setLeft] = useState(coins);
  const scene = useRef({ left: coins, ground: [] as Lying[], air: [] as Flying[] });
  const draw = useRef<() => void>(undefined);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const paint = chestPainter();
    let frame = 0;
    draw.current = () => {
      cancelAnimationFrame(frame);
      const now = performance.now();
      const { ground } = scene.current;
      const moving: Lying[] = [];
      scene.current.air = scene.current.air.filter(({ from, to, rise, start }) => {
        const at = isStill() ? undefined : flight(from, to, rise, (now - start) / 1000);
        if (at) moving.push(at);
        else ground.push({ ...to, pose: FLAT });
        return at;
      });
      ground.sort((a, b) => a.y - b.y); // the nearer ones lie in front
      paint(context, scene.current.left, [...ground, ...moving]);
      if (moving.length) frame = requestAnimationFrame(draw.current!);
    };
    draw.current();
    return () => cancelAnimationFrame(frame);
  }, []);

  function press() {
    const now = scene.current;
    if (!now.left) return;
    const from = PILE[PILE.length - now.left];
    const to = { x: 10 + Math.random() * (CHEST.width - 20), y: CHEST.height - 8 - Math.random() * 9 };
    now.air.push({ from, to: { x: Math.round(to.x), y: Math.round(to.y) }, rise: 22 + Math.random() * 22, start: performance.now() });
    setLeft(--now.left);
    draw.current?.();
  }

  return (
    <button type="button" className={styles.chest} aria-disabled={!left} aria-label={left ? "Throw a coin out of the treasure chest" : "The treasure chest is empty"} onClick={press}>
      <canvas ref={canvas} width={CANVAS.width} height={CANVAS.height} style={{ width: CANVAS.width * ZOOM, height: CANVAS.height * ZOOM, left: -ROOM.side * ZOOM, top: -ROOM.top * ZOOM }} />
    </button>
  );
}
