import Link from "next/link";
import styles from "@/app/lineup/lineup.module.css";
import { DeleteSprite } from "./delete-sprite";

type Props = { run: string; until: string; /** Somebody else made it. */ theirs?: boolean };

/** Under a finished sprite. Its maker can delete it, and anybody else can go and make one. */
export function Below({ run, until, theirs }: Props) {
  return (
    <>
      <div>This sprite is saved until {until}.</div>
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
