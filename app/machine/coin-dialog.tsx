"use client";

import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import { PackKeys } from "./buy";
import styles from "./coin-dialog.module.css";
import { Cross } from "./icons";
import { isStill } from "./reshape";
import { type Said, Strip } from "./strip";

/** How long it takes to slide away, in milliseconds. */
const DOWN = 220;

type Props = {
  open: boolean;
  problem?: Said;
  /** The pack whose checkout is opening. */
  opening?: number;
  onPack: (credits: number) => void;
  /** The visitor closes it. `open` follows. */
  onClose: () => void;
  /** It has slid away, and the focus has no place. */
  onGone: () => void;
};

/** The packs over the machine, for somebody who has coins left. The browser keeps the focus in it. */
export function CoinDialog({ open, problem, opening, onPack, onClose, onGone }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [there, setThere] = useState(open); // also while it slides away
  if (open && !there) setThere(true);

  useLayoutEffect(() => {
    const box = dialog.current;
    if (!box) return;
    if (open) {
      if (!box.open) box.showModal();
      return box.focus(); // and not on its first key, so that a screen reader starts with its name
    }
    if (isStill()) return box.close();
    const timer = setTimeout(() => box.close(), DOWN * 2); // in case the end of the slide is never heard
    return () => clearTimeout(timer);
  }, [open, there]);

  if (!there) return null;
  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      className={styles.dialog}
      aria-labelledby="coin-dialog"
      aria-describedby="coin-dialog-tells"
      data-leaves={!open || undefined}
      style={{ "--down": `${DOWN}ms` } as CSSProperties}
      onCancel={(event) => (event.preventDefault(), onClose())}
      onClick={(event) => event.target === dialog.current && onClose()}
      onAnimationEnd={({ target, pseudoElement }) => !open && target === dialog.current && !pseudoElement && dialog.current.close()}
      onClose={() => {
        if (open) onClose(); // a browser can close it without asking, such as at a second Escape
        setThere(false);
        onGone();
      }}
    >
      <div className={styles.inside}>
        <div className={styles.head}>
          <h2 id="coin-dialog">Need coins?</h2>
          <p id="coin-dialog-tells">1 coin makes 1 sprite</p>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
            <Cross />
          </button>
        </div>
        <Strip said={problem} />
        <PackKeys opening={opening} onPack={onPack} />
      </div>
    </dialog>
  );
}
