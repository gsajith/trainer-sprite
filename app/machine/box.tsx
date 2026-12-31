"use client";

import Link from "next/link";
import { isGroup, sized, spriteSize } from "@/lib/sprite-size";
import { Edge } from "../lineup/edge";
import { useLook } from "../lineup/lineup";
import styles from "./box.module.css";
import machine from "./machine.module.css";

/** One of a visitor's sprites. Without a `sprite` it is still being made. */
export type Kept = { run: string; sprite?: string; made: string };

/** The visitor's sprites in a box of their own under the machine, the newest first. Each leads to its own page. */
export function SpritesBox({ sprites }: { sprites: Kept[] }) {
  const { look, colors } = useLook();
  return (
    <section className={`${machine.machine} ${styles.box}`} aria-labelledby="sprites">
      <h2 id="sprites" className={machine.title}>
        Your sprites
      </h2>
      <ul className={`${machine.screen} ${styles.sprites}`}>
        {sprites.map(({ run, sprite, made }) => {
          const size = spriteSize(sprite ?? "");
          return (
            <li key={run}>
              <Link href={`/sprite/${run}`} prefetch={false} className={machine.well} aria-label={sprite ? `Sprite from ${made}` : "Sprite being made"}>
                {sprite ? (
                  <span className={styles.sprite} style={sized(size)} data-group={isGroup(size)}>
                    <Edge sprite={sprite} look={look} color={colors.lit} />
                    {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
                    <img src={sprite} alt="" />
                  </span>
                ) : (
                  <span className={machine.squares} />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
