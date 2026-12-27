"use client";

import { type ChangeEvent, type DragEvent, useEffect, useState } from "react";
import { NOT_A_PHOTO } from "@/lib/shrink";
import styles from "./photo-picker.module.css";

const MAX_FILE_MB = 20;
const TOO_LARGE = `That photo is over ${MAX_FILE_MB} MB. Choose a smaller one.`;

export type Picked = { file: File } | { error: "not-a-photo" | "too-large"; problem: string };

export function check(file: File): Picked {
  if (!file.type.startsWith("image/")) return { error: "not-a-photo", problem: NOT_A_PHOTO };
  if (file.size > MAX_FILE_MB * 1e6) return { error: "too-large", problem: TOO_LARGE };
  return { file };
}

/** Takes a photo by click, keyboard or drop, and shows it. The photo stays in the browser. */
export function PhotoPicker({ disabled, onPick }: { disabled: boolean; onPick: (picked: Picked) => void }) {
  const [photo, setPhoto] = useState<{ url: string; name: string } | null>(null);

  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  function choose(file: File | undefined) {
    if (!file || disabled) return;
    const picked = check(file);
    setPhoto("file" in picked ? { url: URL.createObjectURL(file), name: file.name } : null);
    onPick(picked);
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    choose(event.target.files?.[0]);
    event.target.value = ""; // so picking the same file again still counts as a change
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    choose(event.dataTransfer.files[0]);
  }

  return (
    <label className={styles.picker} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
      <input type="file" accept="image/*" onChange={onChange} disabled={disabled} className={styles.file} />
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local file, nothing to optimize
        <img src={photo.url} alt={`Your photo, ${photo.name}`} className={styles.photo} />
      ) : null}
      <span className={styles.choose}>{photo ? "Change photo" : "Choose a photo"}</span>
    </label>
  );
}
