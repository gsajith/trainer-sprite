import { Icon } from "../../machine/icons";
import editor from "../../machine/output.module.css";
import styles from "./demo.module.css";

/** The demo take's own line for the scenes, with a lamp for each, in place of the editor's arrows on the picture. `at` is the one that shows. */
export function SceneRow({ count, at, step }: { count: number; at: number; step: (by: number) => void }) {
  return (
    <div className={editor.line} role="group" aria-label="Scene">
      <span aria-hidden="true">Scene</span>
      <button type="button" className={styles.arrow} aria-label="Scene before" onClick={() => step(-1)}>
        <Icon name="left" className={editor.icon} />
      </button>
      <div className={styles.lamps} aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} data-lit={i === at} />
        ))}
      </div>
      <button type="button" className={styles.arrow} aria-label="Next scene" onClick={() => step(1)}>
        <Icon name="right" className={editor.icon} />
      </button>
    </div>
  );
}
