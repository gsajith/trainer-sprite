"use client";

import { startTransition, useActionState } from "react";
import styles from "@/app/lineup/lineup.module.css";
import { forgetBuyer } from "@/app/checkout-notes";
import { Strip } from "@/app/machine/strip";
import { tried } from "@/app/tried";
import { deleteAccount } from "./actions";
import { warning } from "./warning";

export function DeleteAccount({ email, credits }: { email: string; credits: number }) {
  const [error, remove, pending] = useActionState(() => tried(deleteAccount(email, credits)), null);
  const press = () => {
    if (!confirm(warning(email, credits))) return;
    forgetBuyer(); // here, because the deletion leads to another page
    startTransition(remove);
  };
  return (
    <>
      {/* Not a form, which a press before this script has loaded would send without asking. */}
      <button type="button" className={styles.quiet} disabled={pending} onClick={press}>
        {pending ? "Deleting" : "Delete your account"}
      </button>
      <Strip said={error} />
    </>
  );
}
