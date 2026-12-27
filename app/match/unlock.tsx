"use client";

import { useActionState } from "react";
import { unlock } from "./actions";
import styles from "./match.module.css";

export function Unlock() {
  const [error, submit, pending] = useActionState(unlock, null);
  return (
    <form action={submit} className={styles.unlock}>
      <label htmlFor="code">Access code</label>
      <input
        id="code"
        name="code"
        type="password"
        autoComplete="current-password"
        required
        aria-invalid={!!error}
        aria-describedby="code-error"
      />
      <button className={styles.primary} disabled={pending}>
        {pending ? "Checking" : "Open"}
      </button>
      <p id="code-error" role="alert" className={styles.error}>
        {error}
      </p>
    </form>
  );
}
