"use client";

import { useActionState } from "react";
import styles from "@/app/sprite-maker.module.css";
import { deleteSprite } from "./actions";

export function DeleteSprite({ run }: { run: string }) {
  const [error, remove, pending] = useActionState(deleteSprite.bind(null, run), null);
  return (
    <form action={remove} onSubmit={(event) => confirm("Delete this sprite for good?") || event.preventDefault()}>
      <button className={styles.secondary} disabled={pending}>
        {pending ? "Deleting" : "Delete this sprite"}
      </button>
      <p role="alert" className={styles.error}>
        {error}
      </p>
    </form>
  );
}
