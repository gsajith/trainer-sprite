"use client";

import Link from "next/link";
import type { Account } from "@/app/account";
import { startHome } from "@/app/checkout-notes";
import { Cabinet, Machine } from "@/app/machine/machine";
import styles from "@/app/machine/machine.module.css";

/** The page of a sprite that isn't there: the machine as it is while it makes one, with nothing in it. */
export function NoSprite({ account }: { account?: Account }) {
  return (
    <Machine account={account} face="input">
      <Cabinet
        says="No sprite here"
        screen={
          <div data-screen className={`${styles.screen} ${styles.row}`} data-open data-alone>
            <div className={`${styles.wait} ${styles.gone}`}>It has been deleted.</div>
          </div>
        }
        keys={
          <div className={styles.keys}>
            <Link href="/" className={styles.key} onClick={() => startHome()}>
              Make a sprite
            </Link>
          </div>
        }
      />
    </Machine>
  );
}
