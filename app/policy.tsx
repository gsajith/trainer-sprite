import Link from "next/link";
import type { ReactNode } from "react";
import { Lineup } from "./lineup/lineup";
import styles from "./lineup/lineup.module.css";

const SUPPORT = "support@spritebooth.com";

/** A page of plain text, such as the privacy page. `updated` comes from policy-dates.ts and changes with any change to what the page says. */
export function Policy({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <Lineup title={title}>
      <div className={styles.policy}>
        <p>Last updated {updated}</p>
        {children}
        <p>
          <Link href="/">Make a sprite</Link>
        </p>
      </div>
    </Lineup>
  );
}

export const Support = () => <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a>;
