"use client";

import { useState } from "react";
import { NOT_A_PHOTO, shrink } from "@/lib/shrink";
import { MAX_PHOTO_BYTES, type SpriteError, type SpriteReply } from "@/lib/sprite-api";
import { PhotoPicker } from "./photo-picker";
import styles from "./sprite-maker.module.css";

const MESSAGES: Record<SpriteError, string> = {
  "no-person": "There's no person in that photo. Try another one.",
  "several-people": "There's more than one person in that photo. Choose one with a single person, or crop it.",
  refused: "The image model turned that photo down. Try another one.",
  failed: "That didn't work. Try again.",
  locked: "Your access has ended. Reload the page and enter the code again.",
  unavailable: "Sprites aren't available yet.",
  "too-large": "That photo is too large to send. Choose a smaller one.",
  "not-a-photo": NOT_A_PHOTO,
  "too-many": "That's the limit for today. Try again tomorrow.",
};

type State = { step: "ready" | "drawing" } | { step: "done"; sprite: string; scaled: string } | { step: "error"; message: string };

/** Photo in, sprite and both downloads out. */
export function SpriteMaker() {
  const [photo, setPhoto] = useState<File | null>(null);
  const [state, setState] = useState<State>({ step: "ready" });
  const drawing = state.step === "drawing";

  async function make(file: File) {
    setState({ step: "drawing" });
    setState(await ask(file));
  }

  return (
    <>
      <PhotoPicker
        disabled={drawing}
        onPick={(picked) => {
          setPhoto("file" in picked ? picked.file : null);
          setState("file" in picked ? { step: "ready" } : { step: "error", message: picked.problem });
        }}
      />
      <p className={styles.privacy}>
        Your photo goes to TypeSafe, Google and OpenAI, whose models read it and draw the sprite. This site doesn&apos;t store or log it.
      </p>
      <button type="button" className={styles.primary} disabled={!photo || drawing} onClick={() => photo && make(photo)}>
        {drawing ? "Drawing" : "Make my sprite"}
      </button>
      <p role="alert" className={styles.error}>
        {state.step === "error" ? state.message : null}
      </p>
      <div aria-live="polite" aria-busy={drawing}>
        {drawing ? <p>This takes about half a minute.</p> : null}
        {state.step === "done" ? (
          <section className={styles.result} aria-label="Your sprite">
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
            <img src={state.sprite} alt="Your trainer sprite" />
            <a href={state.sprite} download="trainer-sprite.png">
              Download sprite, 80 x 80
            </a>
            <a href={state.scaled} download="trainer-sprite-large.png">
              Download large copy, 1024 x 1024
            </a>
          </section>
        ) : null}
      </div>
    </>
  );
}

async function ask(file: File): Promise<State> {
  const failed = (error: SpriteError): State => ({ step: "error", message: MESSAGES[error] });
  const body = await shrink(file);
  if (!body) return failed("not-a-photo");
  if (body.size > MAX_PHOTO_BYTES) return failed("too-large");
  try {
    const response = await fetch("/api/sprite", { method: "POST", body });
    const reply = (await response.json()) as SpriteReply;
    return "error" in reply ? failed(reply.error) : { step: "done", ...reply };
  } catch {
    return failed("failed");
  }
}
