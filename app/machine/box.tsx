"use client";

import Link from "next/link";
import { isGroup, sized, spriteSize } from "@/lib/sprite-size";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import styles from "./box.module.css";
import machine from "./machine.module.css";

/** One of a visitor's sprites. Without a `sprite` it is still being made. */
export type Kept = { run: string; sprite?: string; /** How many minutes ago it was started. */ minutes: number };

/** Short enough for a phone's wells. A sprite is gone after 30 days. */
export function ago(minutes: number): string {
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${Math.floor(minutes)} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hr ago`;
  const days = Math.floor(minutes / (24 * 60));
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

/** The visitor's sprites in a box of their own under the machine: one row, the newest first, to scroll sideways. Each leads to its own page. */
export function SpritesBox({ sprites }: { sprites: Kept[] }) {
  const { look, colors } = useLook();
  return (
    <section className={`${machine.machine} ${styles.box}`} aria-labelledby="sprites">
      <h2 id="sprites" className={machine.title}>
        Your sprites
      </h2>
      <ul className={`${machine.screen} ${styles.sprites}`} data-more={sprites.length > 3}>
        {sprites.map(({ run, sprite, minutes }) => {
          const size = spriteSize(sprite ?? "");
          return (
            <li key={run}>
              <Link href={`/sprite/${run}`} prefetch={false} className={machine.well} aria-label={sprite ? undefined : "Sprite being made"}>
                {sprite ? (
                  <>
                    <span className={styles.sprite} style={sized(size)} data-group={isGroup(size)}>
                      <Edge sprite={sprite} look={look} color={colors.lit} />
                      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
                      <img src={sprite} alt="Sprite, " />
                    </span>
                    <span className={styles.age}>{ago(minutes)}</span>
                  </>
                ) : (
                  <span className={`${machine.squares} ${styles.waits}`} />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
