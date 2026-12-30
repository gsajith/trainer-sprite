"use client";

import { useState } from "react";
import type { Creature, CreatureSource } from "@/lib/creatures";
import { type Added, Buddies, useCreatures } from "../machine/buddy";
import { Cabinet, Machine } from "../machine/machine";
import machine from "../machine/machine.module.css";

/** The line for the buddies alone, on the machine's screen. `first` are there already. */
export function BuddyScreen({ source, open, first = [] }: { source: CreatureSource; open?: string; first?: Creature[] }) {
  const [buddies, setBuddies] = useState<Added[]>(first.map((one, key) => ({ ...one, key: key + 1 })));
  const [front, setFront] = useState(first.length);
  const reads = useCreatures(source, buddies);
  function add(creature: Creature) {
    const key = Math.max(0, ...buddies.map((one) => one.key)) + 1;
    setBuddies([...buddies, { ...creature, key }]);
    setFront(key);
  }
  return (
    <Machine face="output" account="guest">
      <Cabinet
        keys={null}
        screen={
          <div className={machine.screen} data-screen style={{ padding: 12 }}>
            <Buddies source={source} buddies={buddies} reads={reads} front={front} onChoose={({ key }) => setFront(key)} onAdd={add} onRemove={({ key }) => setBuddies((old) => old.filter((one) => one.key !== key))} open={open} />
          </div>
        }
      />
    </Machine>
  );
}
