import { useEffect, useRef, useState } from "react";
import type { OwnSprite } from "@/lib/runs";
import { type Account, SignInLink } from "../account";
import { useLook } from "../lineup/lineup";
import { GoBack } from "../go-back";
import { SpritesBox, withPicture } from "../machine/box";
import { Input } from "../machine/input";
import { Machine } from "../machine/machine";
import { type Checkout, Line, Privacy, UNOPENED } from "../sprite-screen";

type Props = {
  account: Account;
  /** What the slot shows: the coins they have, with the free sprite. */
  left?: number;
  checkout: Checkout;
  /** What they have made, in the same box as on the home page. */
  sprites?: OwnSprite[];
  /** So many coins have just come. */
  added?: number;
  onPack: (credits: number) => void;
  /** Goes to the home page, once this page looks like it. `soon` is called as it starts to. */
  onHome?: () => void;
  soon?: () => void;
};

/** The out-of-coins screen as a page of its own, for somebody who may still have some. After paying it says thank you. Its ways out turn it into the home page before they go there. */
export function CoinsView({ account, left, checkout, sprites, added, onPack, onHome, soon }: Props) {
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
      <Input
        head={<GoBack gone={!!added /* the red key leads home then */} />}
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
        problem={!here ? undefined : checkout.failed ? UNOPENED : undefined}
        main={{ label: "Choose a photo", press: () => onHome?.() }}
        mainKey={mainKey}
        onPick={() => onHome?.()}
        box={sprites?.length ? <SpritesBox sprites={sprites.map(withPicture)} /> : null}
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
