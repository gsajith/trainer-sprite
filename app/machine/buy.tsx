"use client";

import { type CSSProperties, type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Pack, PACKS, saved } from "@/lib/pack";
import { inCredits } from "../account";
import { useLook } from "../lineup/lineup";
import { Chest } from "./chest";
import styles from "./machine.module.css";
import { isStill } from "./reshape";
import { Slot } from "./slot";
import { SWAP } from "./swap";

type Props = {
  /** No photo is chosen, so nothing stands beside it and it takes the whole row. */
  wide: boolean;
  /** It is on its way out, and goes once that is over. */
  leaves: boolean;
  /** The page of packs says something else than that they are out of coins: what one is for, or how many have just come. Its Back key is the page's own (app/go-back.tsx). */
  coins?: Coins;
  back: Ref<HTMLButtonElement>;
  onBack: () => void;
};

/** What the page of packs knows. `added` have just been paid for. */
export type Coins = { added?: number };

/** How long the chest and its words take to go, in milliseconds. */
export const CHEST_GOES = 260;

/** What stands in the examples' place while nobody has a coin: the chest, the words and a line about coins, one after the other. */
export function OutOfCoins({ wide, leaves, coins, back, onBack }: Props) {
  const { look } = useLook();
  const [told, setTold] = useState(false);
  const times = { "--pop": `${look.chestPop}ms`, "--words-at": `${look.wordsAt}ms`, "--link-at": `${look.linkAt}ms` } as CSSProperties;
  const offer = useRef<HTMLDivElement>(null);
  // Each part goes from where it is, because Back can be pressed before they are all there.
  useLayoutEffect(() => {
    if (!leaves) return;
    const [chest, ...words] = offer.current!.children;
    const how: KeyframeAnimationOptions = { duration: CHEST_GOES, fill: "forwards" };
    const moves = [
      chest.animate({ transform: [getComputedStyle(chest).transform, "scale(0)"] }, { ...how, easing: "cubic-bezier(0.5, -0.4, 0.8, 0.5)" }),
      ...words.map((part) => part.animate({ transform: [getComputedStyle(part).transform, "translateY(10px)"], opacity: [getComputedStyle(part).opacity, "0"] }, { ...how, duration: CHEST_GOES * 0.7, easing: "ease-in" })),
    ];
    return () => moves.forEach((move) => move.cancel());
  }, [leaves]);
  return (
    <>
      {coins ? null : (
        <button ref={back} type="button" className={`${styles.change} ${styles.back}`} data-corner={wide || undefined} data-gone={leaves || undefined} inert={leaves} onClick={onBack}>
          <span className={styles.chevron} aria-hidden="true">
            ‹
          </span>
          Back
        </button>
      )}
      <div ref={offer} className={styles.offer} data-wide={wide} style={times} inert={leaves}>
        <div className={styles.chest}>
          <Chest />
        </div>
        {!coins ? (
          <h2 className={styles.gold}>
            You&apos;re <span>out of</span> coins!
          </h2>
        ) : coins.added ? (
          <Headline key="headline" name="added">
            {inCredits(coins.added)} <span>added!</span>
          </Headline>
        ) : (
          <Headline key="headline" name="tells">
            1 coin <span>makes</span> <span>1 sprite</span>
          </Headline>
        )}
        {coins ? null : <button type="button" className={styles.how} aria-live="polite" data-told={told} onClick={() => setTold(!told)}>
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
        </button>}
      </div>
    </>
  );
}

/** The gold words. New ones slide up into the place of the old ones, which go up and out. */
function Headline({ name, children }: { name: "added" | "tells"; children: ReactNode }) {
  const [shown, setShown] = useState({ name, children });
  const [old, setOld] = useState<typeof shown>();
  const [came, setCame] = useState(false); // stays, or the words would start the page's own entrance once the old ones are gone
  if (name !== shown.name) {
    setShown({ name, children });
    setCame(true);
    if (!isStill()) setOld(shown);
  }
  const look = (of: string) => `${styles.gold} ${of === "tells" ? styles.tells : ""}`;
  return (
    <div className={styles.headline} aria-live="polite">
      <h2 key={name} className={look(name)} data-comes={came || undefined}>
        {children}
      </h2>
      {old ? (
        <p className={look(old.name)} data-leaves aria-hidden="true" onAnimationEnd={() => setOld(undefined)}>
          {old.children}
        </p>
      ) : null}
    </div>
  );
}

/** How the count climbs once the slot is in its place, in milliseconds. */
const CLIMB = { after: SWAP + 120, step: 90, steps: 10 };

/** The way home and the coin slot in place of the pack keys, after paying. The count climbs from what they had to what they have now. */
export function PaidKeys({ added, left, onPress }: { added: number; left: number; onPress: () => void }) {
  const { look } = useLook();
  const [count, setCount] = useState(left - added);
  useEffect(() => {
    const steps = isStill() ? 1 : Math.min(CLIMB.steps, added);
    const timers = Array.from({ length: steps }, (_, i) => setTimeout(() => setCount(left - Math.round(added * (1 - (i + 1) / steps) ** 2)), isStill() ? 0 : CLIMB.after + i * CLIMB.step));
    return () => timers.forEach(clearTimeout);
  }, [added, left]);
  return (
    <div className={`${styles.keys} ${styles.makes} ${styles.paid}`} data-climbs={count !== left || undefined}>
      <button type="button" className={styles.key} onClick={onPress}>
        Back to home
      </button>
      <Slot left={count} spending={false} fills={{ to: left, onPress }} look={look} />
    </div>
  );
}

/** A key for each pack, in place of the machine's own. */
export function PackKeys({ opening, onPack }: { /** The pack whose checkout is opening. */ opening?: number; onPack: (credits: number) => void }) {
  return (
    <div className={`${styles.keys} ${styles.packs}`} data-buy>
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
