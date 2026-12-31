import Link from "next/link";
import { type Account, SignInLink } from "@/app/account";
import styles from "@/app/lineup/lineup.module.css";
import { DeleteSprite } from "./delete-sprite";

type Props = { run: string; /** The day it goes. None for an account's, which stays. */ until?: string; /** Somebody else made it. */ theirs?: boolean; account?: Account };

/** Under a finished sprite. Whatever goes says when, also to a member, whose browser can have made one that never moved to the account. Its maker can delete it, and a guest can keep it by signing in. Anybody else can go and make one. */
export function Below({ run, until, theirs, account }: Props) {
  return (
    <>
      {until ? <div>This sprite is saved until {until}.</div> : null}
      {until && account === "guest" && !theirs ? (
        <div>
          <SignInLink to={`/sprite/${run}`} /> to save it to your account.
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
