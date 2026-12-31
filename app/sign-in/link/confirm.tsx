"use client";

import { Cabinet, Machine } from "@/app/machine/machine";
import machine from "@/app/machine/machine.module.css";
import { signsIn } from "@/lib/visit";
import styles from "../sign-in.module.css";
import { openLink } from "./actions";

/** Names the account that an emailed link signs in to. `current` is whoever is signed in here now, and `by` the browser that asked for the link. */
export function Confirm({ email, current, token, next, by }: { email: string; current: string | null; token: string; next: string; by?: string }) {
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
          <form action={openLink} onSubmit={() => current || signsIn("email") /* who is a member already stays one when the link is used up */} className={styles.panel}>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="next" value={next} />
            {by ? <input type="hidden" name="by" value={by} /> : null}
            <button className={machine.key}>Sign in</button>
          </form>
        }
      />
    </Machine>
  );
}
