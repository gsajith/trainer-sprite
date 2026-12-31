"use client";

import Link from "next/link";
import { useLook } from "@/app/lineup/lineup";
import { Cabinet, Machine } from "@/app/machine/machine";
import machine from "@/app/machine/machine.module.css";
import { Slot } from "@/app/machine/slot";
import { COINS_PAGE } from "@/lib/pack";
import styles from "./account.module.css";
import { DeleteAccount } from "./delete-account";

type Props = { email: string; credits: number; canBuy: boolean };

/** A member's address and coins, the way to more of them, and the way to delete all of it. Their sprites are on the home page. */
export function AccountView({ email, credits, canBuy }: Props) {
  const { look } = useLook();
  return (
    <Machine face="input" narrow account={{ email, credits, canBuy }} counted>
      <Cabinet
        title="Your account"
        screen={
          <div className={styles.about} data-screen>
            <div className={styles.email}>{email}</div>
            <Slot left={credits} spending={false} look={look} />
          </div>
        }
        keys={
          canBuy ? (
            <Link href={COINS_PAGE} className={`${machine.key} ${styles.key}`}>
              Buy more coins
            </Link>
          ) : null
        }
      >
        <DeleteAccount email={email} credits={credits} />
      </Cabinet>
    </Machine>
  );
}

/** Without a way to sign in, which would lead back to these words. */
export function AccountDeleted() {
  return (
    <Machine face="input" narrow>
      <Cabinet
        title="Your account is deleted"
        screen={
          <div className={styles.only} data-screen>
            <Link href="/" className={`${machine.key} ${styles.key}`}>
              Make a sprite
            </Link>
          </div>
        }
        keys={null}
      />
    </Machine>
  );
}
