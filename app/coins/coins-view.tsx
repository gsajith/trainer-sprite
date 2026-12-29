import Link from "next/link";
import { type Account, inCredits, SignInLink } from "../account";
import page from "../lineup/lineup.module.css";
import { Chest } from "../machine/chest";
import { PackKeys } from "../machine/buy";
import { Cabinet, Machine } from "../machine/machine";
import styles from "../machine/machine.module.css";
import { Policies } from "../policies";
import { type Checkout, UNCONFIRMED, UNOPENED } from "../sprite-screen";

type Props = {
  account: Account;
  checkout: Checkout;
  /** So many coins have just come. */
  added?: number;
  /** A payment isn't confirmed yet. */
  waits?: boolean;
  onPack: (credits: number) => void;
};

/** The out-of-coins screen as a page of its own, for somebody who may still have some. */
export function CoinsView({ account, checkout, added, waits, onPack }: Props) {
  const problem = checkout.failed ? UNOPENED : waits ? UNCONFIRMED : undefined;
  return (
    <Machine account={account} face="input">
      <Cabinet
        buying
        screen={
          <div data-screen className={`${styles.screen} ${styles.row}`}>
            <Link href="/" className={`${styles.change} ${styles.new} ${styles.back}`}>
              <span className={styles.chevron} aria-hidden="true">
                ‹
              </span>
              Back
            </Link>
            <div className={styles.offer} data-wide>
              <div className={styles.chest}>
                <Chest />
              </div>
              {/* TEXT_PENDING */}
              <h2 className={added ? styles.gold : `${styles.gold} ${styles.tells}`} aria-live="polite">
                {added ? (
                  <>
                    {inCredits(added)} <span>added!</span>
                  </>
                ) : (
                  <>
                    1 coin <span>makes</span> <span>1 sprite</span>
                  </>
                )}
              </h2>
            </div>
          </div>
        }
        keys={
          <>
            <div className={styles.problem} role="alert" hidden={!problem}>
              {problem ? (
                <div>
                  <b>{problem.title}</b>
                  {problem.text}
                </div>
              ) : null}
            </div>
            <PackKeys opening={checkout.opening} onPack={onPack} />
          </>
        }
      >
        <div className={page.privacy}>
          {account === "guest" ? (
            <p className={styles.browser}>
              Coins stay in this browser. <SignInLink /> to use them everywhere.
            </p>
          ) : null}
          <Policies />
        </div>
      </Cabinet>
    </Machine>
  );
}
