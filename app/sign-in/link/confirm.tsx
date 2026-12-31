import { Cabinet, Machine } from "@/app/machine/machine";
import machine from "@/app/machine/machine.module.css";
import styles from "../sign-in.module.css";
import { openLink } from "./actions";

/** Names the account that an emailed link signs in to. `current` is whoever is signed in here now. */
export function Confirm({ email, current, token, next }: { email: string; current: string | null; token: string; next: string }) {
  return (
    <Machine face="input" narrow>
      <Cabinet
        title="Sign in"
        screen={
          <div className={styles.words} data-screen>
            This signs you in as <strong>{email}</strong>
            {current && current !== email ? `, and out of ${current}` : null}.
          </div>
        }
        keys={
          <form action={openLink} className={styles.panel}>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="next" value={next} />
            <button className={machine.key}>Sign in</button>
          </form>
        }
      />
    </Machine>
  );
}
