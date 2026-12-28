import { BuyPack } from "../account";
import { Lineup } from "../lineup/lineup";
import styles from "../lineup/lineup.module.css";
import { SignInForm } from "./sign-in-form";

type Props = {
  /** The page to go to after signing in, or from the checkout. */
  back: string;
  /** It is the way to a pack. */
  buying?: boolean;
  /** What this browser holds as a guest. */
  credits?: number;
  /** Signing in works. */
  open: boolean;
  google: boolean;
  problem: string | null;
  sent?: string;
};

export function SignInView({ back, buying, credits, open, google, problem, sent }: Props) {
  return (
    // Room for the whole form with a message of two lines above it, so nothing moves when one comes.
    <Lineup title="Sign in" text={open ? null : "Sign-in isn't available yet."} box={buying ? "27.5rem" : "20.5rem"}>
      {buying ? (
        <>
          <BuyPack guest back={back} credits={credits} label="Checkout as guest" className={`${styles.second} ${styles.wide}`} />
          <p className={styles.text}>Coins stay in this browser. Sign in below to use your coins everywhere.</p>
        </>
      ) : null}
      {open ? <SignInForm google={google} next={buying ? `/sign-in?buy=1&next=${encodeURIComponent(back)}` : back} problem={problem} sent={sent} /> : null}
    </Lineup>
  );
}
