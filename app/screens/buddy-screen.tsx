"use client";

import { useState } from "react";
import type { Creature, CreatureSource } from "@/lib/creatures";
import { type Added, Buddies, useCreatures } from "../machine/buddy";
import { Cabinet, Machine } from "../machine/machine";
import machine from "../machine/machine.module.css";

/** The line for the buddies alone, on the machine's screen. `first` are there already. */
export function BuddyScreen({ source, open, first = [] }: { source: CreatureSource; open?: string; first?: Creature[] }) {
  const [buddies, setBuddies] = useState<Added[]>(first.map((one, key) => ({ ...one, key })));
  const reads = useCreatures(source, buddies);
  return (
    <Machine face="output" account="guest">
      <Cabinet
        keys={null}
        screen={
          <div className={machine.screen} data-screen style={{ padding: 12 }}>
            <Buddies source={source} buddies={buddies} reads={reads} onChoose={() => {}} onAdd={(one) => setBuddies((old) => [...old, { ...one, key: Math.max(-1, ...old.map(({ key }) => key)) + 1 }])} onRemove={({ key }) => setBuddies((old) => old.filter((one) => one.key !== key))} open={open} />
          </div>
        }
      />
    </Machine>
  );
}
