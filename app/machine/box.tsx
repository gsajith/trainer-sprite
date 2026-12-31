"use client";

import Link from "next/link";
import { type PointerEvent, useRef, useState } from "react";
import type { OwnSprite } from "@/lib/runs";
import { isGroup, type Size, sized, spriteSize } from "@/lib/sprite-size";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import styles from "./box.module.css";
import machine from "./machine.module.css";
import { isStill } from "./reshape";

/** One of a visitor's sprites. `sprite` is its picture's address. Without one it is still being made. A data URL says its `size` itself. */
export type Kept = { run: string; sprite?: string; size?: Size; /** How many minutes ago it was started. */ minutes: number };

export const withPicture = (one: OwnSprite): Kept => ({ ...one, sprite: one.size && `/api/sprite/${one.run}` });

/** Short enough for a phone's wells. Only a member's sprite gets older than 30 days. */
export function ago(minutes: number): string {
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${Math.floor(minutes)} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hr ago`;
  const days = Math.floor(minutes / (24 * 60));
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
  if (days < 365) return `${Math.floor(days / 30)} mo ago`;
  return `${Math.floor(days / 365)} yr ago`;
}

/** Lets a mouse pull a row sideways, as a finger does. Let go, it glides on to the sprite it was headed for. A pull is no press on what is under it. */
function usePull() {
  const pull = useRef<{ x: number; from: number; last: number; at: number; speed: number; moved: boolean }>(undefined);
  const pulled = useRef(false);
  const start = (event: PointerEvent<HTMLElement>) => {
    pulled.current = false;
    if (event.pointerType !== "mouse" || event.button) return;
    pull.current = { x: event.clientX, from: event.currentTarget.scrollLeft, last: event.clientX, at: event.timeStamp, speed: 0, moved: false };
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const now = pull.current;
    const row = event.currentTarget;
    if (!now) return;
    if (!now.moved) {
      if (Math.abs(event.clientX - now.x) < 5 || row.scrollWidth <= row.clientWidth) return;
      now.moved = pulled.current = true;
      row.setPointerCapture(event.pointerId);
      row.dataset.pulled = "true";
    }
    const time = event.timeStamp - now.at;
    if (time > 0) now.speed = 0.6 * now.speed + (0.4 * (now.last - event.clientX)) / time;
    now.last = event.clientX;
    now.at = event.timeStamp;
    row.scrollLeft = now.from + now.x - event.clientX;
  };
  const end = (event: PointerEvent<HTMLElement>) => {
    const now = pull.current;
    pull.current = undefined;
    if (!now?.moved) return;
    const row = event.currentTarget;
    const glide = event.timeStamp - now.at > 80 ? 0 : now.speed * 180;
    const [first, second] = row.children as unknown as HTMLElement[];
    const step = second.offsetLeft - first.offsetLeft;
    const left = Math.min(Math.round((row.scrollLeft + glide) / step) * step, row.scrollWidth - row.clientWidth);
    const rest = () => delete row.dataset.pulled; // the row's own stops are back once it stands on one
    if (isStill() || Math.abs(left - row.scrollLeft) < 1) {
      row.scrollLeft = left;
      return rest();
    }
    row.addEventListener("scrollend", rest, { once: true });
    row.scrollTo({ left, behavior: "smooth" });
  };
  return {
    onPointerDown: start,
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
    onDragStart: (event: { preventDefault: () => void }) => event.preventDefault(), // a link would be dragged away in its place
    onClickCapture: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (!pulled.current) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

/** Its place has its size before the picture is there, and one far along the row loads as it comes near. */
function Small({ sprite, size }: { sprite: string; size: Size }) {
  const { look, colors } = useLook();
  const [here, setHere] = useState(false); // the edge is drawn from the same picture, so it doesn't ask for it first
  return (
    <span className={styles.sprite} style={sized(size)} data-sprite data-group={isGroup(size)}>
      <Edge sprite={sprite} look={look} color={colors.lit} later={!here} />
      {/* eslint-disable-next-line @next/next/no-img-element -- a sprite is a few kilobytes, and has to stay as it is */}
      <img ref={(img) => void (img?.complete && setHere(true))} src={sprite} alt="Sprite, " loading="lazy" draggable={false} onLoad={() => setHere(true)} onError={() => setHere(true)} />
    </span>
  );
}

/** The visitor's sprites in a box of their own under the machine: one row, the newest first, to scroll sideways. Each leads to its own page. */
export function SpritesBox({ sprites }: { sprites: Kept[] }) {
  const pull = usePull();
  return (
    <section className={`${machine.machine} ${styles.box}`} aria-labelledby="sprites">
      <h2 id="sprites" className={`${machine.title} ${styles.title}`}>
        Your sprites
      </h2>
      <p className={styles.hint}>Tap to edit</p>
      <ul className={`${machine.screen} ${styles.sprites}`} data-more={sprites.length > 3} {...pull}>
        {sprites.map(({ run, sprite, size, minutes }) => (
          <li key={run}>
            <Link href={`/sprite/${run}`} prefetch={false} className={machine.well} aria-label={sprite ? undefined : "Sprite being made"}>
              {sprite ? (
                <>
                  <Small sprite={sprite} size={size ?? spriteSize(sprite)} />
                  <span className={styles.age}>{ago(minutes)}</span>
                </>
              ) : (
                <span className={`${machine.squares} ${styles.waits}`} />
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
