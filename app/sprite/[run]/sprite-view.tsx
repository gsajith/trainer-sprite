"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Account } from "@/app/account";
import { tellHome } from "@/app/checkout-notes";
import { shown, useEnd } from "@/app/run-end";
import { SpriteScreen, type State } from "@/app/sprite-screen";
import { openedFromBox } from "@/app/machine/hand-over";
import type { CreatureSource } from "@/lib/creatures";
import { OWN_PAGE, tellVisit } from "@/lib/visit";

type Props = { run: string; /** None while it is drawn. */ sprite?: string; until?: string; mine: boolean; account?: Account; /** How many sprites its maker can still make, for the wait. */ left?: number; creatures?: CreatureSource };

/** One sprite's own page: the machine that makes it, and then the finished one. It has no photo, which the site never stores. */
export function SpriteView({ run, sprite, until, mine, account, left, creatures }: Props) {
  const router = useRouter();
  const [state, setState] = useState<State>(sprite ? { step: "done", run, sprite, until, saved: false } : { step: "drawing", run });
  const [opened] = useState(() => openedFromBox(run));
  const [counted] = useState(!sprite && mine); // the coin slot has the coins then, and the header doesn't get them afterwards
  useEnd(state.step === "drawing" ? run : undefined, (end) => {
    if (mine && "run" in end && end.state === "done") tellVisit("sprite made"); // its maker loaded the page anew while it was drawn
    if (mine || ("run" in end && end.state === "done")) setState(shown(end));
    else router.refresh(); // there is no sprite here
  });
  return (
    <>
      {mine && <meta name={OWN_PAGE} />}
      <SpriteScreen
        account={account}
        counted={counted}
        state={state}
        theirs={!mine}
        left={left}
        forSale={false}
        creatures={creatures}
        opened={opened}
        onNew={() => router.push("/")}
        onFailed={() => {
          if (state.step === "error") tellHome(state.error);
          router.replace("/"); // which looks the same, and takes the next photo
        }}
        onMake={() => {}}
      />
    </>
  );
}
