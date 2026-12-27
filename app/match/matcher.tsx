"use client";

import { type ChangeEvent, type DragEvent, useEffect, useState } from "react";
import { MAX_UPLOAD_BYTES, type MatchError, type MatchReply, type Version, VERSIONS } from "@/lib/match-api";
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
type Outcome = MatchReply | { message: string };
type State =
  | { step: "ready" }
  | { step: "problem"; message: string }
  | { step: "asked"; versions: Version[]; outcomes: Partial<Record<Version, Outcome>> };

const CHOICES: { label: string; versions: Version[] }[] = [
  { label: VERSIONS.a.name, versions: ["a"] },
  { label: VERSIONS.b.name, versions: ["b"] },
  { label: VERSIONS.c.name, versions: ["c"] },
  { label: VERSIONS.d.name, versions: ["d"] },
  { label: "All four", versions: ["a", "b", "c", "d"] },
];

export function Matcher() {
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [state, setState] = useState<State>({ step: "ready" });
  const [choice, setChoice] = useState(CHOICES[4]);
  const looking = state.step === "asked" && state.versions.some((version) => !state.outcomes[version]);

  useEffect(() => {
    if (photo) return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  function choose(file: File | undefined) {
    if (!file || looking) return;
    const problem = !file.type.startsWith("image/") ? NOT_A_PHOTO : file.size > MAX_FILE_MB * 1e6 ? TOO_LARGE : null;
    setPhoto(problem ? null : { url: URL.createObjectURL(file), name: file.name, file });
    setState(problem ? { step: "problem", message: problem } : { step: "ready" });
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
    const { versions } = choice;
    setState({ step: "asked", versions, outcomes: {} });
    const body = await shrink(file);
    if (!body) return setState({ step: "problem", message: NOT_A_PHOTO });
    if (body.size > MAX_UPLOAD_BYTES) return setState({ step: "problem", message: MESSAGES["too-large"] });
    // Each version shows up as soon as it has an answer.
    for (const version of versions)
      void match(body, version).then((outcome) =>
        setState((now) => (now.step === "asked" ? { ...now, outcomes: { ...now.outcomes, [version]: outcome } } : now)),
      );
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
      <fieldset className={styles.versions} disabled={looking}>
        <legend>Version</legend>
        {CHOICES.map((option) => (
          <label key={option.label}>
            <input type="radio" name="version" checked={choice === option} onChange={() => setChoice(option)} />
            {option.label}
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        className={styles.primary}
        disabled={!photo || looking}
        onClick={() => photo && findMatches(photo)}
      >
        {looking ? "Looking" : "Find matches"}
      </button>

      <p role="alert" className={styles.error}>
        {state.step === "problem" ? state.message : null}
      </p>
      {state.step === "asked" ? (
        <div className={state.versions.length > 1 ? styles.sideBySide : undefined} aria-live="polite" aria-busy={looking}>
          {state.versions.map((version) => (
            <Results key={version} version={version} outcome={state.outcomes[version]} />
          ))}
        </div>
      ) : null}
    </>
  );
}

function Results({ version, outcome }: { version: Version; outcome: Outcome | undefined }) {
  const { name, alike: label } = VERSIONS[version];
  return (
    <section className={styles.results}>
      <h2>{name}</h2>
      {!outcome ? (
        <>
          <p className={styles.cost}>Looking</p>
          <ol className={styles.matches} aria-hidden>
            {[0, 1, 2].map((place) => (
              <li key={place} className={`${styles.match} ${styles.waiting}`} />
            ))}
          </ol>
        </>
      ) : "message" in outcome ? (
        <p className={styles.error}>{outcome.message}</p>
      ) : (
        <>
          <p className={styles.cost}>
            ${outcome.dollars.toFixed(5)}, {outcome.seconds.toFixed(1)} seconds
          </p>
          <ol className={styles.matches}>
            {outcome.matches.map(({ id, pick, alike, reasons, sprite }, place) => (
              <li key={id} className={styles.match}>
                <div className={styles.stage}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- pixel art, already tiny */}
                  <img src={sprite} alt={`Match ${place + 1}`} />
                </div>
                <div>
                  <p className={styles.score}>
                    {pick}% picked, <span>{alike}% {label}</span>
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
        </>
      )}
    </section>
  );
}

async function match(body: Blob, version: Version): Promise<Outcome> {
  try {
    const response = await fetch(`/api/match?version=${version}`, { method: "POST", body });
    const reply = (await response.json()) as MatchReply | { error: MatchError };
    return "error" in reply ? { message: MESSAGES[reply.error] } : reply;
  } catch {
    return { message: MESSAGES.failed };
  }
}
