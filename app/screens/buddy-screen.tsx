"use client";

import { useState } from "react";
import type { Creature, CreatureSource } from "@/lib/creatures";
import { Buddy, useCreature } from "../machine/buddy";
import { Cabinet, Machine } from "../machine/machine";
import machine from "../machine/machine.module.css";

/** The line for the buddy alone, on the machine's screen. `buddy` is the place in the list of one that is there already. */
export function BuddyScreen({ source, open, first }: { source: CreatureSource; open?: string; first?: Creature }) {
  const [buddy, setBuddy] = useState(first);
  const read = useCreature(source, buddy);
  return (
    <Machine face="output" account="guest">
      <Cabinet
        keys={null}
        screen={
          <div className={machine.screen} data-screen style={{ padding: 12 }}>
            <Buddy source={source} buddy={buddy} read={read} chosen={false} onChoose={() => {}} onBuddy={setBuddy} open={open} />
          </div>
        }
      />
    </Machine>
  );
}
