"use client";

import { useActionState } from "react";
import styles from "@/app/sprite-maker.module.css";
import { deleteAccount } from "./actions";
import { warning } from "./warning";

export function DeleteAccount({ email, credits }: { email: string; credits: number }) {
  const [error, remove, pending] = useActionState(deleteAccount.bind(null, credits), null);
  return (
    <form action={remove} onSubmit={(event) => confirm(warning(email, credits)) || event.preventDefault()}>
      <button className={styles.secondary} disabled={pending}>
        {pending ? "Deleting" : "Delete your account"}
      </button>
      <p role="alert" className={styles.error}>
        {error}
      </p>
    </form>
  );
}
