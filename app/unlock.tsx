"use client";

import { useActionState } from "react";
import styles from "./lineup/lineup.module.css";
import { Strip } from "./machine/strip";
import { unlock } from "./match/actions";

/** Asks for the access code. Only the Match tab does. */
export function Unlock() {
  const [error, submit, pending] = useActionState(unlock, null);
  return (
    <form action={submit} className={styles.form}>
      <label htmlFor="code">Access code</label>
      <input id="code" name="code" type="password" autoComplete="current-password" required aria-invalid={!!error} aria-describedby="code-error" />
      <Strip id="code-error" said={error} />
      <button className={styles.primary} disabled={pending}>
        {pending ? "Checking" : "Open"}
      </button>
    </form>
  );
}
