import Link from "next/link";
import { type Account } from "@/app/account";
import { Lineup } from "@/app/lineup/lineup";
import styles from "@/app/lineup/lineup.module.css";
import { spriteSize } from "@/lib/sprite-size";
import { DeleteSprite } from "./delete-sprite";

type Props = { run: string; sprite: string; scaled: string; until: string; mine: boolean; account?: Account };

/** One finished sprite on its own page. Its maker can delete it there, and anybody else can go and make one. */
export function SpriteView({ run, sprite, scaled, until, mine, account }: Props) {
  const { width, height } = spriteSize(sprite);
  return (
    <Lineup title={mine ? "Your sprite" : "Meet this sprite"} you={{ sprite }} account={account} text={`This page is here until ${until}.`}>
      <a href={scaled} download="sprite-large.png" className={styles.primary}>
        Download
      </a>
      <div className={styles.also}>
        <a href={sprite} download="sprite.png" className={styles.quiet}>
          {`${width} x ${height}`}
        </a>
        {mine ? (
          <DeleteSprite run={run} />
        ) : (
          <Link href="/" className={styles.quiet}>
            Make your own
          </Link>
        )}
      </div>
    </Lineup>
  );
}
