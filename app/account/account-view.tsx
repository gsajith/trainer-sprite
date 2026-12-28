"use client";

import Link from "next/link";
import { inCredits } from "@/app/account";
import { Lineup } from "@/app/lineup/lineup";
import look from "@/app/lineup/lineup.module.css";
import { isGroup, isLarge, sized, spriteSize } from "@/lib/sprite-size";
import styles from "./account.module.css";
import { DeleteAccount } from "./delete-account";

type Props = { email: string; credits: number; canBuy: boolean; /** The newest first. */ sprites: { run: string; sprite: string; made: string }[] };

/** A member's credits, their sprites, each a link to its own page, and the way to delete all of it. */
export function AccountView({ email, credits, canBuy, sprites }: Props) {
  return (
    <Lineup title="Your account" account={{ email, credits, canBuy }} text={`You have ${inCredits(credits)}.`}>
      <h2 className={styles.heading}>Your sprites</h2>
      {sprites.length ? (
        <ul className={styles.sprites}>
          {sprites.map(({ run, sprite, made }) => (
            <li key={run}>
              <Link href={`/sprite/${run}`} prefetch={false}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
                <img src={sprite} alt={`Sprite from ${made}`} style={sized(spriteSize(sprite))} data-group={isGroup(spriteSize(sprite))} data-large={isLarge(spriteSize(sprite))} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className={look.text}>No sprites yet. The ones you make while signed in stay here for 30 days.</p>
          <Link href="/" className={look.primary}>
            Make a sprite
          </Link>
        </>
      )}
      <DeleteAccount email={email} credits={credits} />
    </Lineup>
  );
}

/** Without a way to sign in, which would lead back to these words. */
export function AccountDeleted() {
  return (
    <Lineup title="Your account is deleted">
      <Link href="/" className={look.primary}>
        Make a sprite
      </Link>
    </Lineup>
  );
}
