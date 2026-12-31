import Link from "next/link";
import type { ReactNode } from "react";
import { GoBack } from "./go-back";
import { Cabinet, Machine } from "./machine/machine";
import styles from "./policy.module.css";
import { whoIsHere } from "./who";

const SUPPORT = "support@spritebooth.com";

/** A page of plain text, such as the privacy page. `updated` comes from policy-dates.ts and changes with any change to what the page says. */
export async function Policy({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <Machine face="input" account={await whoIsHere()}>
      <Cabinet
        title={title}
        head={<GoBack />}
        screen={
          <div className={styles.policy} data-screen data-text>
            <p>Last updated {updated}</p>
            {children}
            <p>
              <Link href="/">Make a sprite</Link>
            </p>
          </div>
        }
        keys={null}
      />
    </Machine>
  );
}

export const Support = () => <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a>;
