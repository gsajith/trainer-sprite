"use client";

import { type CSSProperties, type ReactNode, useState } from "react";
import { both } from "@/lib/palette";
import { Art } from "../lineup/art";
import styles from "./strip.module.css";

export type Said = { title?: string; text?: ReactNode; /** It leaves the choice to the visitor. */ warns?: boolean };

/** What went wrong, or a warning, the same everywhere on the site. It pops open when there is something to say, and folds shut with its last words still in it when there isn't. */
export function Strip({ said, id }: { said?: Said | string | null; id?: string }) {
  const now = typeof said === "string" ? (said ? { text: said } : undefined) : (said ?? undefined);
  const [last, setLast] = useState(now);
  if (now && (now.title !== last?.title || now.text !== last?.text || now.warns !== last?.warns)) setLast(now);
  const shown = now ?? last;
  return (
    // The machine's own colors, for the pages without one.
    <div className={styles.fold} data-fold hidden={!now} style={{ "--ink": both("ink"), "--rim": both("rim"), "--warn": both("warn"), "--fault": both("fault") } as CSSProperties}>
      <div id={now && id} className={styles.strip} data-warns={shown?.warns} role="alert">
        <Art name={shown?.warns ? "caution" : "alert"} />
        {shown ? (
          <div>
            {shown.title ? <b>{shown.title}</b> : null}
            {shown.text}
          </div>
        ) : null}
      </div>
    </div>
  );
}
