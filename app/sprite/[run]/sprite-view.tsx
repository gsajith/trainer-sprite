import Link from "next/link";
import { type Account } from "@/app/account";
import styles from "@/app/lineup/lineup.module.css";
import { Machine } from "@/app/machine/machine";
import { Output } from "@/app/machine/output";
import type { CreatureSource } from "@/lib/creatures";
import { DeleteSprite } from "./delete-sprite";

type Props = { run: string; sprite: string; until: string; mine: boolean; account?: Account; creatures?: CreatureSource };

/** One finished sprite on its own page: the machine as it was when the sprite was done, without the photo, which the site never stores. Its maker can delete it there, and anybody else can go and make one. */
export function SpriteView({ run, sprite, until, mine, account, creatures }: Props) {
  return (
    <Machine face="output" account={account}>
      <Output sprite={sprite} run={run} creatures={creatures}>
        <div>This page is here until {until}.</div>
        {mine ? (
          <DeleteSprite run={run} />
        ) : (
          <Link href="/" className={styles.quiet}>
            Make your own
          </Link>
        )}
      </Output>
    </Machine>
  );
}
