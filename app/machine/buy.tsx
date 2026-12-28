"use client";

import { type CSSProperties, type Ref, useState } from "react";
import { type Pack, PACKS, saved } from "@/lib/pack";
import { inCredits } from "../account";
import { useLook } from "../lineup/lineup";
import { Chest } from "./chest";
import styles from "./machine.module.css";

type Props = {
  /** No photo is chosen, so nothing stands beside it and it takes the whole row. */
  wide: boolean;
  back: Ref<HTMLButtonElement>;
  onBack: () => void;
};

/** What stands in the examples' place while nobody has a coin: the chest, the words and a line about coins, one after the other. */
export function OutOfCoins({ wide, back, onBack }: Props) {
  const { look } = useLook();
  const [told, setTold] = useState(false);
  const times = { "--pop": `${look.chestPop}ms`, "--words-at": `${look.wordsAt}ms`, "--link-at": `${look.linkAt}ms` } as CSSProperties;
  return (
    <>
      <button ref={back} type="button" className={`${styles.change} ${styles.new} ${styles.back}`} onClick={onBack}>
        <span className={styles.chevron} aria-hidden="true">
          ‹
        </span>
        Back
      </button>
      <div className={styles.offer} data-wide={wide} data-tall={look.phoneSign === "tall"} style={times}>
        <div className={styles.chest}>
          <Chest />
        </div>
        <h2 className={styles.gold}>
          You&apos;re <span>out of</span> coins!
        </h2>
        <button type="button" className={styles.how} aria-live="polite" data-told={told} onClick={() => setTold(!told)}>
          {told ? (
            "1 coin makes 1 sprite"
          ) : (
            <>
              <span>How to use coins</span>
              <span className={styles.chevron} aria-hidden="true">
                ›
              </span>
            </>
          )}
        </button>
      </div>
    </>
  );
}

/** A key for each pack, in place of the machine's own. */
export function PackKeys({ opening, onPack }: { /** The pack whose checkout is opening. */ opening?: number; onPack: (credits: number) => void }) {
  const { look } = useLook();
  return (
    <div className={`${styles.keys} ${styles.packs}`} data-buy data-tall={look.phoneSign === "tall"}>
      {PACKS.map((pack) => (
        <button key={pack.credits} type="button" className={`${styles.key} ${styles.pack}`} aria-disabled={!!opening} onClick={() => opening || onPack(pack.credits)}>
          {opening === pack.credits ? "Opening checkout" : <Offer pack={pack} />}
        </button>
      ))}
    </div>
  );
}

function Offer({ pack }: { pack: Pack }) {
  const less = saved(pack);
  return (
    <>
      <span>{inCredits(pack.credits)}</span>
      <span className={styles.price}>
        {less ? <s aria-hidden="true">${pack.dollars + less}</s> : null}
        <b>${pack.dollars}</b>
        {less ? <span className={styles.unseen}>instead of ${pack.dollars + less}</span> : null}
      </span>
      {less ? <em>Save ${less}</em> : null}
    </>
  );
}
