"use client";

import { startTransition, useActionState } from "react";
import styles from "@/app/lineup/lineup.module.css";
import { forgetBuyer } from "@/app/checkout-notes";
import { Strip } from "@/app/machine/strip";
import { tried } from "@/app/tried";
import { deleteAccount } from "./actions";
import { warning } from "./warning";

export function DeleteAccount({ email, credits }: { email: string; credits: number }) {
  const [error, remove, pending] = useActionState(async () => {
    try {
      return await tried(deleteAccount(email, credits));
    } catch (leaves) {
      forgetBuyer(); // only a redirect gets here: the member is gone, or somebody else is here
      throw leaves;
    }
  }, null);
  return (
    <>
      {/* Not a form, which a press before this script has loaded would send without asking. */}
      <button type="button" className={styles.quiet} disabled={pending} onClick={() => confirm(warning(email, credits)) && startTransition(remove)}>
        {pending ? "Deleting" : "Delete your account"}
      </button>
      <Strip said={error} />
    </>
  );
}
