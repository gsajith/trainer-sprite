"use client";

import { useEffect, useState } from "react";
import { NOT_A_PHOTO, shrink } from "@/lib/shrink";
import { MAX_PHOTO_BYTES, type SpriteError, type SpriteReply, type SpriteRun } from "@/lib/sprite-api";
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

type State =
  | { step: "ready" }
  // Without a run while the photo is on its way. Not mine: an earlier drawing was still running, so that one is shown.
  | { step: "drawing"; run?: string; mine: boolean }
  | { step: "done"; sprite: string; scaled: string }
  | { step: "error"; message: string };

const failed = (error: SpriteError): State => ({ step: "error", message: MESSAGES[error] });

/** Photo in, sprite and both downloads out. After a reload it goes on with the visitor's last run. */
export function SpriteMaker({ last }: { last?: SpriteRun }) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [state, setState] = useState<State>(() => (last ? shown(last) : { step: "ready" }));
  const drawing = state.step === "drawing";
  const run = drawing ? state.run : undefined;

  // The server draws whether or not the page is open, so the page only asks how it goes.
  useEffect(() => {
    if (!run) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const again = () => {
      timer = setTimeout(async () => {
        const next = await look(run);
        if (gone) return;
        if (next) setState(next);
        else again();
      }, 2000);
    };
    again();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [run]);

  async function make(file: File) {
    setState({ step: "drawing", mine: true });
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
        Your photo goes to TypeSafe, Google and OpenAI, whose models read it and draw the sprite. This site doesn&apos;t store or log it. It keeps the sprite for 30 days.
      </p>
      <button type="button" className={styles.primary} disabled={!photo || drawing} onClick={() => photo && make(photo)}>
        {drawing ? "Drawing" : "Make my sprite"}
      </button>
      <p role="alert" className={styles.error}>
        {state.step === "error" ? state.message : null}
      </p>
      <div aria-live="polite" aria-busy={drawing}>
        {drawing ? <p>{state.mine ? "This takes about half a minute." : "The sprite you started earlier is still being drawn, so that one comes first."}</p> : null}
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

function shown(reply: SpriteReply, mine = true): State {
  if ("error" in reply) return failed(reply.error);
  return reply.state === "done" ? { step: "done", sprite: reply.sprite, scaled: reply.scaled } : { step: "drawing", run: reply.run, mine };
}

async function ask(file: File): Promise<State> {
  const body = await shrink(file);
  if (!body) return failed("not-a-photo");
  if (body.size > MAX_PHOTO_BYTES) return failed("too-large");
  const run = crypto.randomUUID();
  try {
    const response = await fetch("/api/sprite", { method: "POST", body, headers: { "x-run": run } });
    const reply = (await response.json()) as SpriteReply;
    return shown(reply, !("run" in reply) || reply.run === run);
  } catch {
    // The answer got lost, but the drawing may have started. Asking for the run tells.
    return { step: "drawing", run, mine: true };
  }
}

/** Undefined while it runs, and while there is no answer: the drawing goes on without one. */
async function look(run: string): Promise<State | undefined> {
  try {
    const response = await fetch(`/api/sprite?run=${run}`);
    if (response.status >= 500) return undefined;
    const state = shown((await response.json()) as SpriteReply);
    return state.step === "drawing" ? undefined : state;
  } catch {
    return undefined;
  }
}
