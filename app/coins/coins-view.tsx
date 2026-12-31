import { useEffect, useRef, useState } from "react";
import { type Account, SignInLink } from "../account";
import { useLook } from "../lineup/lineup";
import { GoBack } from "../go-back";
import { Input } from "../machine/input";
import { Machine } from "../machine/machine";
import { type Checkout, Line, Privacy, UNCONFIRMED, UNOPENED } from "../sprite-screen";

type Props = {
  account: Account;
  /** What the slot shows: the coins they have, with the free sprite. */
  left?: number;
  checkout: Checkout;
  /** So many coins have just come. */
  added?: number;
  /** A payment isn't confirmed yet. */
  waits?: boolean;
  onPack: (credits: number) => void;
  /** Goes to the home page, once this page looks like it. `soon` is called as it starts to. */
  onHome?: () => void;
  soon?: () => void;
};

/** The out-of-coins screen as a page of its own, for somebody who may still have some. After paying it says thank you. Its ways out turn it into the home page before they go there. */
export function CoinsView({ account, left, checkout, added, waits, onPack, onHome, soon }: Props) {
  const { look } = useLook();
  const [here, setHere] = useState(true);
  const mainKey = useRef<HTMLButtonElement>(null);
  const goes = look.tileFlip + 3 * look.backGap + 260;
  useEffect(() => {
    if (here || !onHome) return;
    const timer = setTimeout(onHome, goes);
    return () => clearTimeout(timer);
  }, [here, onHome, goes]);
  return (
    <Machine account={account} counted={!here || !!added} face="input" news={here && added ? "Thank you!" : undefined}>
      <GoBack gone={!here} />
      <Input
        left={left}
        spending={false}
        buying={here}
        onBuying={() => {
          setHere(false);
          soon?.();
        }}
        onPack={onPack}
        coins={{ added }}
        opening={checkout.opening}
        busy={false}
        problem={!here ? undefined : checkout.failed ? UNOPENED : waits ? UNCONFIRMED : undefined}
        main={{ label: "Choose a photo", press: () => onHome?.() }}
        mainKey={mainKey}
        onPick={() => onHome?.()}
      >
        <Privacy>
          <Line here={here && account === "guest"}>
            Coins stay in this browser. <SignInLink /> to use them everywhere.
          </Line>
        </Privacy>
      </Input>
    </Machine>
  );
}
