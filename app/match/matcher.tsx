"use client";

import { type ChangeEvent, type DragEvent, useEffect, useState } from "react";
import { MAX_UPLOAD_BYTES, type MatchError, type MatchResult } from "@/lib/match-api";
import styles from "./match.module.css";
import { shrink } from "./shrink";

const MAX_FILE_MB = 20;
const NOT_A_PHOTO = "That file can't be read as a photo. Try a JPEG or PNG.";
const TOO_LARGE = `That photo is over ${MAX_FILE_MB} MB. Choose a smaller one.`;

const MESSAGES: Record<MatchError, string> = {
  locked: "Your access has ended. Reload the page and enter the code again.",
  unavailable: "Match isn't set up on this server.",
  "too-large": "That photo is too large to send. Choose a smaller one.",
  "not-a-photo": "That photo can't be used. Try another one.",
  "too-many": "That's the limit for now. Try again later.",
  failed: "No answer this time. Try again.",
};

type Photo = { url: string; name: string; file: File };
type State = { step: "ready" | "looking" } | { step: "done"; matches: MatchResult[] } | { step: "error"; message: string };

export function Matcher() {
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [state, setState] = useState<State>({ step: "ready" });
  const looking = state.step === "looking";

  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  function choose(file: File | undefined) {
    if (!file || looking) return;
    const problem = !file.type.startsWith("image/") ? NOT_A_PHOTO : file.size > MAX_FILE_MB * 1e6 ? TOO_LARGE : null;
    setPhoto(problem ? null : { url: URL.createObjectURL(file), name: file.name, file });
    setState(problem ? { step: "error", message: problem } : { step: "ready" });
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    choose(event.target.files?.[0]);
    event.target.value = ""; // so picking the same file again still counts as a change
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    choose(event.dataTransfer.files[0]);
  }

  async function findMatches({ file }: Photo) {
    setState({ step: "looking" });
    setState(await match(file));
  }

  return (
    <>
      <label className={styles.picker} onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
        <input type="file" accept="image/*" onChange={onPick} disabled={looking} className={styles.file} />
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local file, nothing to optimize
          <img src={photo.url} alt={`Your photo, ${photo.name}`} className={styles.photo} />
        ) : null}
        <span className={styles.choose}>{photo ? "Change photo" : "Choose a photo"}</span>
      </label>
      <p className={styles.privacy}>
        Your photo goes to TypeSafe, whose Jev model reads it. This site doesn&apos;t store or log it.
      </p>
      <button
        type="button"
        className={styles.primary}
        disabled={!photo || looking}
        onClick={() => photo && findMatches(photo)}
      >
        {looking ? "Looking" : "Find matches"}
      </button>

      <p role="alert" className={styles.error}>
        {state.step === "error" ? state.message : null}
      </p>
      <div aria-live="polite" aria-busy={looking}>
        {looking ? (
          <ol className={styles.matches} aria-label="Looking for matches">
            {[0, 1, 2].map((place) => (
              <li key={place} className={`${styles.match} ${styles.waiting}`} />
            ))}
          </ol>
        ) : null}
        {state.step === "done" ? (
          <ol className={styles.matches} aria-label="Closest matches">
            {state.matches.map(({ id, pick, alike, reasons, sprite }, place) => (
              <li key={id} className={styles.match}>
                <div className={styles.stage}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- pixel art, already tiny */}
                  <img src={sprite} alt={`Match ${place + 1}`} />
                </div>
                <div>
                  <p className={styles.score}>
                    {pick}% picked, <span>{alike}% alike in pose</span>
                  </p>
                  <ul className={styles.reasons}>
                    {reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </>
  );
}

async function match(file: File): Promise<State> {
  const body = await shrink(file);
  if (!body) return { step: "error", message: NOT_A_PHOTO };
  if (body.size > MAX_UPLOAD_BYTES) return { step: "error", message: MESSAGES["too-large"] };
  try {
    const response = await fetch("/api/match", { method: "POST", body });
    const reply = (await response.json()) as { matches: MatchResult[] } | { error: MatchError };
    return "matches" in reply
      ? { step: "done", matches: reply.matches }
      : { step: "error", message: MESSAGES[reply.error] };
  } catch {
    return { step: "error", message: MESSAGES.failed };
  }
}
