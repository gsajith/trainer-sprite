import { both } from "@/lib/palette";
import styles from "./scene.module.css";

/** The meadow behind every page. It is fixed to the window, so it stands beside the page's <main> and not in it: that one is a query container, which holds fixed parts in older browsers.
    Day or night is the system's, unless `night` says so. */
export function Scene({ night }: { night?: boolean }) {
  return (
    <div className={styles.scene} data-night={night} aria-hidden="true">
      <div className={styles.sky} style={{ background: `linear-gradient(${both("skyHigh")} var(--ground), ${both("leaf")} 0)` }} />
      <div className={styles.stars} />
      <div className={styles.meadow} />
      <div className={styles.grass} />
      <div className={styles.fence} />
      <div className={`${styles.fence} ${styles.right}`} />
      <div className={styles.bushes} />
      <div className={styles.corner} />
      <div className={`${styles.corner} ${styles.right}`} />
    </div>
  );
}
