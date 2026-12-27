"use client";

import { type ChangeEvent, type DragEvent, useEffect, useState } from "react";
import { NOT_A_PHOTO } from "@/lib/shrink";
import styles from "./photo-picker.module.css";

const MAX_FILE_MB = 20;
const TOO_LARGE = `That photo is over ${MAX_FILE_MB} MB. Choose a smaller one.`;

export type Picked = { file: File } | { problem: string };

/** Takes a photo by click, keyboard or drop, and shows it. The photo stays in the browser. */
export function PhotoPicker({ disabled, onPick }: { disabled: boolean; onPick: (picked: Picked) => void }) {
  const [photo, setPhoto] = useState<{ url: string; name: string } | null>(null);

  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  function choose(file: File | undefined) {
    if (!file || disabled) return;
    const problem = !file.type.startsWith("image/") ? NOT_A_PHOTO : file.size > MAX_FILE_MB * 1e6 ? TOO_LARGE : null;
    setPhoto(problem ? null : { url: URL.createObjectURL(file), name: file.name });
    onPick(problem ? { problem } : { file });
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
