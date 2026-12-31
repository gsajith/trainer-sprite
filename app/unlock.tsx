"use client";

import { useActionState } from "react";
import styles from "./lineup/lineup.module.css";
import { unlock } from "./match/actions";

/** Asks for the access code. Only the Match tab does. */
export function Unlock() {
  const [error, submit, pending] = useActionState(unlock, null);
  return (
    <form action={submit} className={styles.form}>
      <label htmlFor="code">Access code</label>
      <input id="code" name="code" type="password" autoComplete="current-password" required aria-invalid={!!error} aria-describedby="code-error" />
      <div id="code-error" role="alert" className={styles.text}>
        {error}
      </div>
      <button className={styles.primary} disabled={pending}>
        {pending ? "Checking" : "Open"}
      </button>
    </form>
  );
}
