import { Lineup } from "@/app/lineup/lineup";
import styles from "@/app/lineup/lineup.module.css";
import { openLink } from "./actions";

/** Names the account that an emailed link signs in to. `current` is whoever is signed in here now. */
export function Confirm({ email, current, token, next }: { email: string; current: string | null; token: string; next: string }) {
  const text = (
    <>
      This signs you in as <strong>{email}</strong>
      {current && current !== email ? `, and out of ${current}` : null}.
    </>
  );
  return (
    <Lineup title="Sign in" text={text}>
      <form action={openLink} className={styles.form}>
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="next" value={next} />
        <button className={styles.primary}>Sign in</button>
      </form>
    </Lineup>
  );
}
