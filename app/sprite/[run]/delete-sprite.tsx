"use client";

import { useActionState } from "react";
import styles from "@/app/lineup/lineup.module.css";
import { Strip } from "@/app/machine/strip";
import { tried } from "@/app/tried";
import { deleteSprite } from "./actions";

export function DeleteSprite({ run }: { run: string }) {
  const [error, remove, pending] = useActionState(() => tried(deleteSprite(run)), null);
  return (
    <form action={remove} onSubmit={(event) => confirm("Delete this sprite for good?") || event.preventDefault()}>
      <button className={styles.quiet} disabled={pending}>
        {pending ? "Deleting" : "Delete"}
      </button>
      <Strip said={error} />
    </form>
  );
}
