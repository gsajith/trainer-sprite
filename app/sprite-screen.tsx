"use client";

import Link from "next/link";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import type { Pair } from "@/lib/pairs";
import { type SpriteError, type SpriteRun } from "@/lib/sprite-api";
import { type Account, inCredits } from "./account";
import { Lineup } from "./lineup/lineup";
import styles from "./lineup/lineup.module.css";
import { Input } from "./machine/input";
import { Machine, type Sign } from "./machine/machine";
import { isMaking, isOutput, useMove } from "./machine/move";
import { Output } from "./machine/output";

export type State =
  /** `added` is how many credits a payment just brought. `earlierFailed` means that a drawing of another photo came first and gave no sprite. */
  | { step: "ready"; added?: number; earlierFailed?: boolean }
  // Without a run while the photo is on its way. `chosen` means it is of the chosen photo. It isn't when an earlier drawing was still running.
  // `before` is the sprite to go back to when it turns out that the run never started. `paid` means that the press used a credit.
  | { step: "drawing"; run?: string; chosen: boolean; before?: SpriteRun; paid?: boolean }
  | { step: "done"; run: string; sprite: string; scaled: string; chosen: boolean; saved: boolean }
  | { step: "error"; error: SpriteError; creditBack?: boolean };

const PROBLEMS: Record<SpriteError, { title: string; text?: string }> = {
  "no-person": { title: "There's no one in that photo", text: "Try another one." },
  "several-people": { title: "One person at a time", text: "Choose a photo with one person, or crop this one." },
  refused: { title: "We couldn't use that photo", text: "Try another one." },
  failed: { title: "That didn't work" },
  locked: { title: "Your access has ended", text: "Enter the code again." },
  unavailable: { title: "Sprites aren't available yet" },
  "too-large": { title: "That photo is too large", text: "Choose a smaller one." },
  "not-a-photo": { title: "That file isn't a photo", text: "Try a JPEG or PNG." },
  "free-used": { title: "You've already used your free sprite." },
  "too-many": { title: "Our server is overloaded right now.", text: "Please try again later or buy credits to use the premium server." },
  "too-many-failed": { title: "Too many of your drawings failed today, please try again tomorrow." },
};
/** With these the photo is the trouble, so the way on is another one. */
const PHOTO_PROBLEMS: SpriteError[] = ["no-person", "several-people", "refused", "too-large", "not-a-photo"];

type Props = {
  pairs: Pair[];
  account?: Account;
  state: State;
  /** The chosen photo's address in the browser. */
  photo?: string;
  /** Whether the next drawing uses a credit that somebody bought. */
  usesCredit: boolean;
  /** How many sprites this visitor can still make: the free one while they have it, and their credits. Unknown when the database didn't answer. */
  left?: number;
  /** The page is being read again, so `left` can be from before the last drawing ended. */
  refreshing?: boolean;
  /** Whether credits can be bought. */
  forSale: boolean;
  words?: RefObject<HTMLDivElement | null>;
  mainKey?: RefObject<HTMLButtonElement | null>;
  /** The key that saves the sprite. */
  saveKey?: RefObject<HTMLAnchorElement | null>;
  onPhoto: (file: File) => void;
  /** Back to a machine without a photo. */
  onNew: () => void;
  onMake: () => void;
  /** For /screens: the kind of sprite on the sign, and a share key that only copies. */
  sign?: Sign;
  copies?: boolean;
};

/** The home page in each of its states. /screens shows them all with made-up ones. */
export function SpriteScreen({ pairs, account, state, photo, usesCredit, left, refreshing, forSale, words, mainKey, saveKey, onPhoto, onNew, onMake, sign, copies }: Props) {
  // What was left when the machine's key was pressed, null when that was unknown, and which photo went away with "New photo".
  const [before, setBefore] = useState<number | null>();
  const [old, setOld] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const drawing = state.step === "drawing";
  const [stage, setStage] = useMove({
    answer: state.step === "error" ? "failed" : state.step === "ready" ? undefined : !state.chosen ? "earlier" : state.step === "done" ? state : undefined,
    waits: drawing && state.chosen && !!photo,
    saveKey,
    words,
    onNew,
  });
  // The sprite is of a photo chosen earlier, so the one chosen now isn't shown beside it and still has to be drawn.
  const another = state.step === "done" && !state.chosen && !!photo;
  const pick = () => picker.current?.click();
  const take = (file: File | undefined) => file && !drawing && !stage && onPhoto(file);
  const making = isMaking(stage);
  const makes = usesCredit ? "Make my sprite, 1 credit" : "Make my sprite";
  const button = (label: string, onClick: () => void, className = styles.primary) => (
    <button key={label} type="button" className={className} onClick={onClick}>
      {label}
    </button>
  );
  const quiet = (label: string, onClick: () => void) => button(label, onClick, styles.quiet);

  let title = photo ? "Ready when you are" : "There's a spot for you";
  let text: ReactNode = null;
  if (state.step === "ready" && state.earlierFailed) text = "The one you started earlier didn't work.";
  let actions: ReactNode = (
    <>
      {photo ? button(makes, onMake) : button("Choose a photo", pick)}
      {photo ? quiet("Change photo", pick) : null}
      <Privacy />
    </>
  );
  if (state.step === "drawing") {
    title = "Drawing your sprite...";
    text = state.chosen ? "About half a minute" : "You started this one earlier, so it comes first.";
    actions = null;
  } else if (state.step === "done") {
    title = "There you are";
    text = "You started this one earlier. Your new photo is next.";
    actions = (
      <>
        <a href={state.scaled} download="sprite-large.png" className={styles.primary}>
          Download
        </a>
        {button(makes, onMake, styles.second)}
        <div className={styles.also}>
          <a href={state.sprite} download="sprite.png" className={styles.quiet}>
            80 x 80
          </a>
          {quiet("New photo", pick)}
          <Link href={`/sprite/${state.run}`} className={styles.quiet}>
            Its page
          </Link>
        </div>
      </>
    );
  }

  // A failed drawing gave its coin back, which the page only knows once it is read again.
  const had = (making || (refreshing && state.step === "error")) && before !== undefined ? (before ?? undefined) : left;
  const input = (
    <input
      ref={picker}
      type="file"
      accept="image/*"
      aria-label="Photo"
      hidden
      onChange={(event) => {
        take(event.target.files?.[0]);
        event.target.value = ""; // so picking the same file again still counts as a change
      }}
    />
  );

  // An answer that comes while the machine is still on its way waits for it, and so does everything it says.
  const output = stage ? isOutput(stage) : state.step === "done" && !another;
  const problem = state.step === "error" && !making ? state : undefined;
  /** What the machine's key does next. After some refusals there is nothing to do. */
  const main = () => {
    const make = {
      label: "Make my sprite",
      costs: !!had,
      press: () => {
        setBefore(had ?? null);
        setStage("pressed");
        onMake();
      },
    };
    if (problem?.error === "locked") return { label: "Enter the code", press: () => location.reload() };
    if (problem?.error === "unavailable" || problem?.error === "too-many-failed") return undefined;
    return photo && !(problem && PHOTO_PROBLEMS.includes(problem.error)) ? make : { label: "Choose a photo", press: pick };
  };
  let news: string | undefined;
  if (making) news = "Drawing your sprite. This takes 15 to 30 seconds.";
  else if (stage === "arrive") news = "Your sprite is ready.";
  else if (state.step === "ready" && state.added) news = `${inCredits(state.added)} added.`;

  if (stage || output || state.step === "error" || (state.step === "ready" && !state.earlierFailed))
    return (
      <Machine account={account} news={news} face={output ? "output" : "input"} stage={stage} onDrop={take}>
        {output && state.step === "done" ? (
          <Output
            sign={sign}
            stage={stage}
            photo={photo}
            sprite={state.sprite}
            run={state.run}
            saved={state.saved}
            mainKey={saveKey}
            onNew={() => {
              if (!photo) return onNew();
              setOld(photo);
              setStage("unturn");
            }}
            copies={copies}
          />
        ) : (
          <Input
            account={account}
            sign={sign}
            stage={stage}
            photo={photo}
            old={old}
            left={had}
            spending={making && !!had}
            forSale={forSale}
            problem={problem && { title: PROBLEMS[problem.error].title, text: [PROBLEMS[problem.error].text, problem.creditBack && "Your credit is back."].filter(Boolean).join(" ") }}
            main={main()}
            mainKey={mainKey}
            onPick={pick}
          >
            <Privacy />
          </Input>
        )}
        {input}
      </Machine>
    );

  return (
    <Lineup
      pairs={pairs}
      you={{ photo: another ? undefined : photo, sprite: state.step === "done" ? state.sprite : undefined, busy: drawing }}
      account={account}
      title={title}
      text={text}
      words={words}
      onFrame={drawing ? undefined : pick}
      onDrop={take}
    >
      {actions}
      {input}
    </Lineup>
  );
}

function Privacy() {
  return (
    <div className={styles.privacy}>
      <details>
        <summary>How photos are handled</summary>
        Your photo goes to TypeSafe, Google and OpenAI, whose models read it and draw the sprite. This site doesn&apos;t store or log it. It keeps the sprite for 30 days, with a fingerprint that recognizes the same photo but can&apos;t show it. To count free sprites it keeps a code made from your IP address for up to 90 days, never the address itself. A deleted sprite leaves a record of its ID, type, start time and cost.
      </details>
      {/* In a new tab, because leaving this page loses the chosen photo. */}
      <nav aria-label="Policies">
        <a href="/privacy" target="_blank">
          Privacy
        </a>
        <a href="/terms" target="_blank">
          Terms
        </a>
      </nav>
    </div>
  );
}
