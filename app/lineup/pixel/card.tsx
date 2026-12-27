import type { Look } from "@/lib/look";
import type { Palette } from "@/lib/pixel";
import { Edge } from "../edge";
import { Art } from "./art";
import styles from "./pixel.module.css";
import { Scene } from "./scene";

type Props = { look: Look; sprite: string; number: string; made: string; colors: Palette; night: boolean; size: number };

/** The finished sprite on a pass of its own, with a name to fill in. */
export function Card({ look, sprite, number, made, colors, night, size }: Props) {
  return (
    <div className={styles.hang}>
      <span className={styles.strap} />
      <span className={styles.clip} />
      <section className={`${styles.box} ${styles.card}`} aria-label="Your trainer pass">
        <div className={styles.top}>
          <span className={styles.value} style={{ width: "auto" }}>Trainer</span>
          <span className={styles.value} style={{ width: "auto" }}>{number}</span>
        </div>
        <span className={styles.slot} />
        <div className={styles.inside}>
          <div className={styles.fields}>
            <label>
              <span className={styles.label}>Name</span>
              <input className={styles.value} maxLength={12} placeholder="Type it" autoComplete="off" spellCheck={false} />
            </label>
            <div>
              <span className={styles.label}>Made</span>
              <span className={styles.value}>{made}</span>
            </div>
            <div className={styles.stamps} aria-hidden="true">
              <span className={styles.stamp}>
                <Art name="sun" colors={colors} />
              </span>
              <span className={styles.stamp} />
              <span className={styles.stamp} />
              <span className={styles.stamp} />
            </div>
          </div>
          <div className={styles.window}>
            <Scene colors={colors} night={night} size={size} small />
            <Edge sprite={sprite} look={look} />
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
            <img src={sprite} alt="Your trainer sprite" />
          </div>
        </div>
        <span className={styles.shine} />
        <span className={styles.flash} />
      </section>
      <div className={styles.sparks} aria-hidden="true">
        <Art name="spark" colors={colors} />
        <Art name="spark" colors={colors} />
        <Art name="spark" colors={colors} />
      </div>
    </div>
  );
}
