"use client";

import { useActionState } from "react";
import styles from "@/app/lineup/lineup.module.css";
import { deleteSprite } from "./actions";

export function DeleteSprite({ run }: { run: string }) {
  const [error, remove, pending] = useActionState(deleteSprite.bind(null, run), null);
  return (
    <form action={remove} onSubmit={(event) => confirm("Delete this sprite for good?") || event.preventDefault()}>
      <button className={styles.quiet} disabled={pending}>
        {pending ? "Deleting" : "Delete"}
      </button>
      <div role="alert" className={styles.text}>
        {error}
      </div>
    </form>
  );
}
