import Link from "next/link";
import { type Account, SignInLink } from "@/app/account";
import styles from "@/app/lineup/lineup.module.css";
import { DeleteSprite } from "./delete-sprite";

type Props = { run: string; until: string; /** Somebody else made it. */ theirs?: boolean; account?: Account };

/** Under a finished sprite. Its maker can delete it, and anybody else can go and make one. A member hears nothing of the day it goes. */
export function Below({ run, until, theirs, account }: Props) {
  return (
    <>
      {typeof account === "object" ? null : <div>This sprite is saved until {until}.</div>}
      {account === "guest" && !theirs ? (
        <div>
          <SignInLink /> to save it to your account.
        </div>
      ) : null}
      {theirs ? (
        <Link href="/" className={styles.quiet}>
          Make your own
        </Link>
      ) : (
        <DeleteSprite run={run} />
      )}
    </>
  );
}
