import Link from "next/link";
import { Lineup } from "@/app/lineup/lineup";
import styles from "@/app/lineup/lineup.module.css";

export default function NoSprite() {
  return (
    <Lineup title="No sprite here" text="It was deleted, or its 30 days are over.">
      <Link href="/" className={styles.primary}>
        Make a sprite
      </Link>
    </Lineup>
  );
}
