"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PACK } from "@/lib/pack";
import { NOT_A_PHOTO, shrink } from "@/lib/shrink";
import { FREE_SPRITES, MAX_PHOTO_BYTES, type SpriteError, type SpriteReply, type SpriteRun } from "@/lib/sprite-api";
import { BuyPack, SignInLink } from "./account";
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
  "free-used": "You've already used your free sprite.",
  "too-many": "Our server is overloaded right now. Please try again later or buy credits to use the premium server.",
  "too-many-failed": "Too many of your drawings failed today, please try again tomorrow.",
};

type State =
  | { step: "ready" }
  // Without a run while the photo is on its way. `chosen` means it is of the chosen photo. It isn't when an earlier drawing was still running.
  // `before` is the sprite to go back to when it turns out that the run never started.
  | { step: "drawing"; run?: string; chosen: boolean; before?: SpriteRun }
  | { step: "done"; run: string; sprite: string; scaled: string; chosen: boolean; saved: boolean }
  | { step: "error"; message: string; outOfSprites?: boolean };

/** Session storage: the run whose start the server hasn't answered yet, for a reload in that moment. */
const SENT = "sprite-run";

const failed = (error: SpriteError): State => ({ step: "error", message: MESSAGES[error], outOfSprites: error === "free-used" || error === "too-many" });

/**
 * Photo in, sprite and both downloads out. After a reload it goes on with the visitor's last run. `credits` is null for
 * a guest, `usesCredit` says whether the next drawing uses one, and `forSale` whether more can be bought.
 */
export function SpriteMaker({ last, credits, usesCredit, forSale }: { last?: SpriteRun; credits: number | null; usesCredit: boolean; forSale: boolean }) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [state, setState] = useState<State>(() => (last ? shown(last) : { step: "ready" }));
  const [loaded] = useState(last); // as the page came in, whatever a refresh brings later
  const router = useRouter();
  const status = useRef<HTMLDivElement>(null);
  const drawing = state.step === "drawing";
  const run = drawing ? state.run : undefined;
  const chosen = drawing && state.chosen;
  const before = drawing ? state.before : undefined;

  useEffect(() => {
    const sent = sessionStorage.getItem(SENT);
    sessionStorage.removeItem(SENT);
    if (!sent || sent === loaded?.run || loaded?.state === "running") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server can't see the storage, so it is read after the first render
    setState({ step: "drawing", run: sent, chosen: true, before: loaded?.state === "done" ? loaded : undefined });
  }, [loaded]);

  // The server draws whether or not the page is open, so the page only asks how it goes.
  useEffect(() => {
    if (!run) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let looks = 0;
    const again = () => {
      timer = setTimeout(async () => {
        const next = await look(run, ++looks);
        if (gone) return;
        if (!next) return again();
        setState(shown(before && !("run" in next) ? before : next, chosen));
        // For the credits, which come back after a failure. And Next.js keeps this page as it came in and shows that on Back from the sprite's page, so it has to know the new sprite.
        router.refresh();
      }, 2000);
    };
    again();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [run, chosen, before, router]);

  async function make(file: File, again = false) {
    setState({ step: "drawing", chosen: true });
    setState(await ask(file, again, usesCredit));
    router.refresh(); // the start can have used a credit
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
        Your photo goes to TypeSafe, Google and OpenAI, whose models read it and draw the sprite. This site doesn&apos;t store or log it. It keeps the sprite for 30 days, with a fingerprint that recognizes the same photo but can&apos;t show it.
      </p>
      <button type="button" className={styles.primary} disabled={!photo || drawing || (state.step === "done" && state.chosen)} onClick={() => photo && make(photo)}>
        {drawing ? "Drawing" : usesCredit ? "Make my sprite, 1 credit" : "Make my sprite"}
      </button>
      <p role="alert" className={styles.error}>
        {state.step === "error" ? state.message : null}
      </p>
      {state.step === "error" && state.outOfSprites && !credits && forSale ? <MoreSprites guest={credits === null} /> : null}
      <div ref={status} tabIndex={-1} aria-live="polite" aria-busy={drawing}>
        {drawing ? <p>{state.chosen ? "This takes about half a minute." : "The sprite you started earlier is still being drawn, so that one comes first."}</p> : null}
        {state.step === "done" ? (
          <section className={styles.result} aria-label="Your sprite">
            {state.saved ? <p>You already made this sprite from the same photo.</p> : null}
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL */}
            <img src={state.sprite} alt="Your trainer sprite" />
            <a href={state.sprite} download="trainer-sprite.png">
              Download sprite, 80 x 80
            </a>
            <a href={state.scaled} download="trainer-sprite-large.png">
              Download large copy, 1024 x 1024
            </a>
            <Link href={`/sprite/${state.run}`}>Open this sprite&apos;s page</Link>
            {(FREE_SPRITES > 1 || credits) && photo && state.chosen ? (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => {
                  status.current?.focus(); // this button goes away while it draws, and the keyboard's place with it
                  make(photo, true);
                }}
              >
                {usesCredit ? "Draw again for 1 credit" : "Draw again"}
              </button>
            ) : null}
          </section>
        ) : null}
      </div>
    </>
  );
}

/** The price, before anybody has to sign in. Paying and signing in both lead back to this page. */
export function MoreSprites({ guest }: { guest: boolean }) {
  if (!guest) return <p><BuyPack /></p>; // names the price itself
  return (
    <p>
      {PACK.credits} more sprites cost {PACK.price}. <SignInLink label="Sign in to buy" />
    </p>
  );
}

function shown(reply: SpriteReply, chosen = true, saved = false): State {
  if ("error" in reply) return failed(reply.error);
  if (reply.state === "running") return { step: "drawing", run: reply.run, chosen };
  return { step: "done", run: reply.run, sprite: reply.sprite, scaled: reply.scaled, chosen, saved };
}

/** `mayPay` says that the button named the credit. Without it the server uses none, even if the free sprite has gone since the page loaded. */
async function ask(file: File, again: boolean, mayPay: boolean): Promise<State> {
  const body = await shrink(file);
  if (!body) return failed("not-a-photo");
  if (body.size > MAX_PHOTO_BYTES) return failed("too-large");
  const run = crypto.randomUUID();
  sessionStorage.setItem(SENT, run);
  try {
    const response = await fetch("/api/sprite", { method: "POST", body, headers: { "x-run": run, ...(again && { "x-again": "1" }), ...(mayPay && { "x-credit": "1" }) } });
    const reply = (await response.json()) as SpriteReply;
    sessionStorage.removeItem(SENT);
    if ("error" in reply || reply.run === run) return shown(reply);
    // Another run: the saved sprite of this photo, or an earlier drawing that still runs.
    const saved = reply.state === "done";
    return shown(reply, saved, saved);
  } catch {
    // The answer got lost, but the drawing may have started. Asking for the run tells.
    return { step: "drawing", run, chosen: true };
  }
}

/** How the run ended. Undefined while it runs, and while there is no answer: the drawing goes on without one. */
async function look(run: string, looks: number): Promise<SpriteReply | undefined> {
  try {
    const response = await fetch(`/api/sprite?run=${run}`);
    // Unknown at first can mean that the server is still reading the photo.
    if (response.status >= 500 || (response.status === 404 && looks < 5)) return undefined;
    const reply = (await response.json()) as SpriteReply;
    return "state" in reply && reply.state === "running" ? undefined : reply;
  } catch {
    return undefined;
  }
}
