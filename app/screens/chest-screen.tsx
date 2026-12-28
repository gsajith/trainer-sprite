import type { CSSProperties } from "react";
import { both } from "@/lib/palette";
import { Chest } from "../machine/chest";
import styles from "./chest-screen.module.css";

/** The chest alone, on a screen like the machine's. */
export function ChestScreen({ coins }: { coins?: number }) {
  return (
    <div className={styles.page} style={{ "--screen": both("screen"), "--rim": both("rim") } as CSSProperties}>
      <div className={styles.screen}>
        <Chest coins={coins} />
      </div>
    </div>
  );
}
