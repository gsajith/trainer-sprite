"use client";

import Link from "next/link";
import { type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PACK } from "@/lib/pack";
import type { Pair } from "@/lib/pairs";
import { FREE_SPRITES, type SpriteError, type SpriteRun } from "@/lib/sprite-api";
import { type Account, BuyPack, inCredits, SignInLink } from "./account";
import { Lineup, Tuning } from "./lineup/lineup";
import styles from "./lineup/lineup.module.css";
import { Input } from "./machine/input";
import type { Sign } from "./machine/machine";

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
  /** Whether credits can be bought. */
  forSale: boolean;
  words?: RefObject<HTMLDivElement | null>;
  mainKey?: RefObject<HTMLButtonElement | null>;
  onPhoto: (file: File) => void;
  /** `named` says that the pressed button named what the drawing costs. */
  onMake: (again: boolean, named: boolean) => void;
  /** For /screens: the kind of sprite on the sign, and the machine with the coin on its way in. */
  sign?: Sign;
  spending?: boolean;
};

/** The home page in each of its states. /screens shows them all with made-up ones. */
export function SpriteScreen({ pairs, account, state, photo, usesCredit, left, forSale, words, mainKey, onPhoto, onMake, sign, spending }: Props) {
  // What was left when the machine's key was pressed. The machine stays until its coin is in, however fast the answer comes.
  const [before, setBefore] = useState<number>();
  const { spend } = useContext(Tuning).look;
  const picker = useRef<HTMLInputElement>(null);
  const drawing = state.step === "drawing";
  // The sprite is of a photo chosen earlier, so the one chosen now isn't shown beside it and still has to be drawn.
  const another = state.step === "done" && !state.chosen && !!photo;
  const pick = () => picker.current?.click();
  const take = (file: File | undefined) => file && !drawing && onPhoto(file);
  const credits = typeof account === "object" ? (account.credits ?? 0) : null;
  const makes = usesCredit ? "Make my sprite, 1 credit" : "Make my sprite";
  const button = (label: string, onClick: () => void, className = styles.primary) => (
    <button key={label} type="button" className={className} onClick={onClick}>
      {label}
    </button>
  );
  const draw = (again = false) => onMake(again, usesCredit); // these buttons name a credit only when it is a bought one
  const quiet = (label: string, onClick: () => void) => button(label, onClick, styles.quiet);

  let title = photo ? "Ready when you are" : "There's a spot for you";
  let text: ReactNode = null;
  if (state.step === "ready" && state.earlierFailed) text = "The one you started earlier didn't work.";
  let actions: ReactNode = (
    <>
      {photo ? button(makes, () => draw()) : button("Choose a photo", pick)}
      {photo ? quiet("Change photo", pick) : null}
      <Privacy />
    </>
  );
  if (state.step === "drawing") {
    title = "Drawing your sprite...";
    text = state.chosen ? "About half a minute" : "You started this one earlier, so it comes first.";
    actions = null;
  } else if (state.step === "done") {
    title = state.saved ? "You made this one already" : "There you are";
    if (another) text = "You started this one earlier. Your new photo is next.";
    actions = (
      <>
        <a href={state.scaled} download="sprite-large.png" className={styles.primary}>
          Download
        </a>
        {(FREE_SPRITES > 1 || credits) && photo && state.chosen ? button(usesCredit ? "Make another, 1 credit" : "Make another", () => draw(true), styles.second) : null}
        {another ? button(makes, () => draw(), styles.second) : null}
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
  } else if (state.step === "error") {
    const { error, creditBack } = state;
    ({ title } = PROBLEMS[error]);
    text = [PROBLEMS[error].text, creditBack && "Your credit is back."].filter(Boolean).join(" ");
    const outOfSprites = error === "free-used" || error === "too-many";
    if (outOfSprites && !credits && forSale)
      // The price comes before anybody has to sign in. Paying and signing in both lead back to this page.
      actions = (
        <>
          <p className={styles.text}>
            {credits === null ? `${inCredits(PACK.credits)} for ${PACK.price}. ` : null}One credit draws one sprite.
          </p>
          {credits === null ? <SignInLink label="Sign in to buy" className={styles.primary} /> : <BuyPack credits={credits} className={styles.primary} />}
          {photo && error === "too-many" ? quiet("Try again", () => draw()) : null}
        </>
      );
    else if (error === "locked") actions = button("Enter the code", () => location.reload());
    else if (error === "unavailable" || error === "too-many-failed") actions = null;
    else if (PHOTO_PROBLEMS.includes(error)) actions = button("Choose another photo", pick);
    else if (!photo) actions = button("Choose a photo", pick);
    else
      actions = (
        <>
          {button(usesCredit ? makes : "Try again", () => draw())}
          {quiet("Change photo", pick)}
        </>
      );
  }

  useEffect(() => {
    if (before === undefined) return;
    const timer = setTimeout(() => {
      flushSync(() => setBefore(undefined));
      words?.current?.focus(); // the machine goes away, and the keyboard's place with it
    }, spend);
    return () => clearTimeout(timer);
  }, [before, spend, words]);
  const machine = before !== undefined || spending || (state.step === "ready" && !state.earlierFailed);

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

  if (machine)
    return (
      <Input
        account={account}
        sign={sign}
        photo={photo}
        left={before ?? left}
        spending={before !== undefined || !!spending}
        forSale={forSale}
        news={state.step === "ready" && state.added ? `${inCredits(state.added)} added.` : undefined}
        mainKey={mainKey}
        onPick={pick}
        onMake={() => {
          if (left) setBefore(left);
          onMake(false, !!left);
        }}
        onDrop={take}
      >
        <Privacy />
        {input}
      </Input>
    );

  return (
    <Lineup
      pairs={pairs}
      you={{ photo: another ? undefined : photo, sprite: state.step === "done" ? state.sprite : undefined, busy: drawing }}
      account={account}
      title={title}
      text={text}
      problem={state.step === "error"}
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
      Your photo goes to TypeSafe, Google and OpenAI to be drawn. We don&apos;t store it. Your sprite is kept for 30 days.
      <details>
        <summary>How photos are handled</summary>
        Your photo goes to TypeSafe, Google and OpenAI, whose models read it and draw the sprite. This site doesn&apos;t store or log it. It keeps the sprite for 30 days, with a fingerprint that recognizes the same photo but can&apos;t show it.
      </details>
    </div>
  );
}
