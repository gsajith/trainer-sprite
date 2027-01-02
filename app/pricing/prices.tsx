import type { Account } from "../account";
import { GoBack } from "../go-back";
import { Cabinet } from "../machine/machine";
import machine from "../machine/machine.module.css";
import { Packs } from "./packs";
import styles from "./prices.module.css";
import { FreeTiles, Later, ManySprites, Start } from "./tiles";

type Props = {
  /** The sign's line: what is free. */
  free: string;
  /** What the first sprite costs, up to "no sign-in". */
  first: string;
  /** What one more sprite costs. */
  rate: string;
  account: Account;
  credits?: number;
  /** This browser has had its free sprite. */
  used: boolean;
};

/**
 * A sign over two machines: what is free, and what coins buy. The free one is the page's machine as every other page has one, and the ways between
 * the pages move that (hand-over.ts). They find the sign by `data-board` and the paid one by `data-beside`, and let both come out from behind it.
 */
export function Prices({ free, first, rate, account, credits, used }: Props) {
  return (
    <>
      <div className={styles.board} data-board>
        <div className={machine.sign}>
          <h2>Pricing</h2>
          <p>{free}</p>
        </div>
      </div>
      <div className={styles.duo}>
        <Cabinet
          title="Free"
          more="features"
          plain
          head={<GoBack />}
          screen={
            <div className={styles.free} data-screen data-text>
              <FreeTiles first={first} />
              <Start used={used} />
            </div>
          }
          keys={null}
        />
        <div className={`${machine.machine} ${styles.paid}`} data-beside>
          <div className={`${machine.screen} ${styles.lit}`}>
            <h2 className={`${machine.gold} ${styles.gold}`}>Paid features</h2>
            <ManySprites />
            <div>
              <h3>Create more sprites</h3>
              <p>{rate}</p>
            </div>
            <Later />
          </div>
          <section className={styles.buy} aria-labelledby="buy">
            <h3 id="buy">Buy more coins:</h3>
            <Packs account={account} credits={credits} />
          </section>
        </div>
      </div>
    </>
  );
}
