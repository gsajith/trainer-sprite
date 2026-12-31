"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { inCredits } from "@/app/account";
import { GoBack } from "@/app/go-back";
import { useLook } from "@/app/lineup/lineup";
import { COIN, drawCoin, REST } from "@/app/machine/coin";
import { Cabinet, Machine } from "@/app/machine/machine";
import machine from "@/app/machine/machine.module.css";
import { useResting } from "@/app/machine/slot";
import { COINS_PAGE } from "@/lib/pack";
import styles from "./account.module.css";
import { DeleteAccount } from "./delete-account";

type Props = { email: string; credits: number; canBuy: boolean };

/** A member's address and coins, the way to more of them, and the way to delete all of it. Their sprites are on the home page. */
export function AccountView({ email, credits, canBuy }: Props) {
  return (
    <Machine face="input" narrow account={{ email, credits, canBuy }} counted>
      <Cabinet
        head={<GoBack />}
        title="Your account"
        screen={
          <div className={styles.about} data-screen>
            <div className={styles.email}>{email}</div>
            <Coins count={credits} />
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

/** The machine's coin, which moves as in its slot, and how many there are. */
function Coins({ count }: { count: number }) {
  const { look } = useLook();
  const coin = useRef<HTMLCanvasElement>(null);
  const turn = useResting(coin, true, look);
  useEffect(() => drawCoin(coin.current!.getContext("2d")!, REST), []);
  return (
    <div className={styles.coins}>
      <canvas ref={coin} width={COIN} height={COIN} aria-hidden="true" onMouseEnter={turn} onClick={turn} />
      <span aria-hidden="true">×{count}</span>
      <span className={machine.unseen}>{inCredits(count)}</span>
    </div>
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
