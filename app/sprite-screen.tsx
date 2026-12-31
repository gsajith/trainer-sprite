"use client";

import Link from "next/link";
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import type { CreatureSource } from "@/lib/creatures";
import type { Box } from "@/lib/jev";
import type { Pair } from "@/lib/pairs";
import type { SpriteError, SpriteRun, Warning } from "@/lib/sprite-api";
import { spriteSize } from "@/lib/sprite-size";
import { type Account, inCredits, SignInLink } from "./account";
import { Lineup } from "./lineup/lineup";
import styles from "./lineup/lineup.module.css";
import { type Kept, SpritesBox } from "./machine/box";
import { Entrance } from "./machine/entrance";
import { Input } from "./machine/input";
import { Machine, type Sign } from "./machine/machine";
import machine from "./machine/machine.module.css";
import { isMaking, isOutput, useMove } from "./machine/move";
import { type Arranged, Output } from "./machine/output";
import type { Picture } from "./machine/picture";
import { isStill } from "./machine/reshape";
import { Policies } from "./policies";

export type State =
  /** `added` is how many credits a payment just brought, and with `starts` the first of them goes to the chosen photo without a press. `earlierFailed` means that a drawing of another photo came first and gave no sprite. */
  | { step: "ready"; added?: number; starts?: boolean; earlierFailed?: boolean }
  /** Back from paying, and the credits aren't there yet. */
  | { step: "unconfirmed" }
  /** The photo is on its way and is looked at. Nothing is used up yet. */
  | { step: "checking" }
  /** It may not work out, and the visitor decides. */
  | { step: "warned"; warning: Warning }
  // Without a run only on /screens. `chosen` means it is of the chosen photo. It isn't when an earlier drawing was still running.
  // `before` is the sprite to go back to when it turns out that the run never started. `paid` means that the press used a credit, and is unknown when the drawing isn't of this press.
  // `person` is where the chosen photo's nearest person is, when that is known.
  | { step: "drawing"; run?: string; chosen: boolean; before?: SpriteRun; paid?: boolean; person?: Box }
  | { step: "done"; run: string; sprite: string; scaled: string; chosen: boolean; saved: boolean; person?: Box }
  | { step: "error"; error: SpriteError; creditBack?: boolean; /** Seconds until a limit is over. */ wait?: number };

/** What came of a press on a pack key: the pack whose checkout is opening, or that none opened. */
export type Checkout = { opening?: number; failed?: boolean };

/** Back from paying, the visitor sees the photo and the new count for so long before the sprite starts, in milliseconds. */
const LOOK_FIRST = 900;

const PROBLEMS: Record<SpriteError, { title: string; text?: string }> = {
  // Every refusal says the same, so that nobody can try out what passes (issue #26).
  refused: { title: "We couldn't use that photo", text: "Try a clear photo of one adult." },
  failed: { title: "That didn't work" },
  unchecked: { title: "That didn't work", text: "Please try again." },
  "photo-limit": { title: "No more photos right now" },
  locked: { title: "Your access has ended", text: "Enter the code again." },
  unavailable: { title: "Sprites aren't available yet" },
  "too-large": { title: "That photo is too large", text: "Choose a smaller one." },
  "not-a-photo": { title: "That file isn't a photo", text: "Try a JPEG or PNG." },
  "free-used": { title: "You've already used your free sprite." },
  "too-many": { title: "Free sprites are gone for today.", text: "Try again tomorrow, or use coins." },
  "too-many-failed": { title: "We can't draw more for you today.", text: "Please try again tomorrow." },
};
/** With these the photo is the trouble, so the way on is another one. */
const PHOTO_PROBLEMS: SpriteError[] = ["refused", "too-large", "not-a-photo"];

const WARNINGS: Record<Warning, { title: string; text: string }> = {
  "several-people": { title: "There's more than one person", text: "We're not good at drawing more than one person yet." },
  "not-whole": { title: "We can't see all of you", text: "We recommend full body photos. Otherwise we don't know your full outfit." },
  unclear: { title: "This photo may be hard to draw", text: "We recommend a bright, sharp photo of you standing and facing the camera." },
};

/** What these two say after their titles while group sprites are on. */
const WITH_GROUPS = { refused: "Try a clear photo of the people you want drawn.", "several-people": "Sprites get less detailed with more people." };

/** What the strip says of a payment, here and on the page of packs. */
export const UNCONFIRMED: { title: string; text?: string } = { title: "Your coins aren't here yet.", text: "They show up once your payment is confirmed." };
export const UNOPENED: typeof UNCONFIRMED = { title: "Checkout didn't open. Try again." };

/** What the strip above the keys says. */
function said(state: State, groups?: boolean): { title: string; text?: string; warns?: boolean } | undefined {
  if (state.step === "unconfirmed") return UNCONFIRMED;
  if (state.step === "warned") return { ...WARNINGS[state.warning], ...(groups && state.warning === "several-people" && { text: WITH_GROUPS[state.warning] }), warns: true };
  if (state.step !== "error") return undefined;
  const problem = PROBLEMS[state.error] ?? PROBLEMS.refused; // a drawing that failed before issue #26 can have a reason that is gone
  const { title, text } = groups && problem === PROBLEMS.refused ? { ...problem, text: WITH_GROUPS.refused } : problem;
  return { title, text: [text, state.wait && `Try again in ${inWords(state.wait)}.`, state.creditBack && "Your coin is back."].filter(Boolean).join(" ") };
}

function inWords(seconds: number): string {
  const [count, unit] = seconds < 3600 ? [Math.ceil(seconds / 60), "minute"] : [Math.ceil(seconds / 3600), "hour"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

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
  /** The last drawing failed and gave its credit or free sprite back, which `left` doesn't count yet. */
  cameBack?: boolean;
  /** Whether credits can be bought. */
  forSale: boolean;
  /** The machine shows the pack keys. */
  buying?: boolean;
  checkout?: Checkout;
  /** Takes the pack keys out or puts them away. `by` is what was pressed for them. */
  onBuying?: (buying: boolean, by?: "make key" | "coin slot") => void;
  /** Goes to pay for the pack of so many credits. */
  onPack?: (credits: number) => void;
  /** Whether group sprites are on (lib/groups.ts), which only the server knows. */
  groups?: boolean;
  words?: RefObject<HTMLDivElement | null>;
  mainKey?: RefObject<HTMLButtonElement | null>;
  /** The key that saves the sprite. */
  saveKey?: RefObject<HTMLAnchorElement | null>;
  onPhoto: (file: File) => void;
  /** Back to a machine without a photo. */
  onNew: () => void;
  onMake: () => void;
  creatures?: CreatureSource;
  /** For /screens: the kind of sprite on the sign, and buddies that are there already. */
  arranged?: Arranged;
  sign?: Sign;
  /** What this visitor has made and what is being made, the newest first. */
  sprites?: Kept[];
};

/** The home page in each of its states. /screens shows them all with made-up ones. */
export function SpriteScreen({ pairs, account, state, photo, usesCredit, left, cameBack, forSale, groups, buying = false, checkout, onBuying, onPack, words, mainKey, saveKey, onPhoto, onNew, onMake, creatures, arranged, sign, sprites }: Props) {
  // What was left when a button that draws was pressed, null when that was unknown, and which photo went away with "New photo".
  const [before, setBefore] = useState<number | null>();
  const [old, setOld] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const drawn = useRef<Picture>(undefined); // on the finished screen
  const drawing = state.step === "drawing";
  const checking = state.step === "checking";
  const ours = (state.step === "drawing" || state.step === "done") && state.chosen; // a drawing of the chosen photo
  const [stage, setStage] = useMove({
    answer: state.step === "error" ? "failed" : state.step !== "drawing" && state.step !== "done" ? undefined : !state.chosen ? "earlier" : state.step === "done" ? state : undefined,
    waits: drawing && state.chosen && !!photo,
    saveKey,
    words,
    onNew,
  });
  // The coin goes in once the photo is found fine, not at the press.
  const [step, setStep] = useState(state.step);
  if (step !== state.step) {
    setStep(state.step);
    if (step === "checking" && ours) setStage("pressed");
  }
  // The sprite is of a photo chosen earlier, so the one chosen now isn't shown beside it and still has to be drawn.
  const another = state.step === "done" && !state.chosen && !!photo;
  const pick = () => picker.current?.click();
  const take = (file: File | undefined) => file && !drawing && !checking && !stage && !buying && onPhoto(file);
  const making = isMaking(stage);
  const had = (making || cameBack) && before !== undefined ? (before ?? undefined) : left;
  const make = () => {
    if (had === 0 && forSale) return onBuying?.(true, "make key"); // nothing to spend, so nothing is sent either
    setBefore(had ?? null);
    onMake();
  };
  const starts = state.step === "ready" && !!state.starts && !!photo;
  const start = useEffectEvent(make);
  useEffect(() => {
    if (!starts) return;
    const timer = setTimeout(() => start(), LOOK_FIRST);
    return () => clearTimeout(timer);
  }, [starts]);
  const makes = usesCredit ? "Make my sprite, 1 coin" : "Make my sprite";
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
      {photo ? button(makes, make) : button("Choose a photo", pick)}
      {photo ? quiet("Change photo", pick) : null}
      <Privacy />
    </>
  );
  if (state.step === "drawing") {
    title = "Drawing your sprite...";
    // In a tab of its own, because the chosen photo is only on this page.
    const earlier = state.run ? (
      <a href={`/sprite/${state.run}`} target="_blank">
        earlier sprite
      </a>
    ) : (
      "earlier sprite"
    );
    text = state.chosen ? "About half a minute" : <>Finishing your {earlier} first.</>;
    actions = null;
  } else if (state.step === "done") {
    const { width, height } = spriteSize(state.sprite);
    title = "There you are";
    text = "You started this one earlier. Your new photo is next.";
    actions = (
      <>
        <a href={state.scaled} download="sprite-large.png" className={styles.primary}>
          Download
        </a>
        {button(makes, make, styles.second)}
        <div className={styles.also}>
          <a href={state.sprite} download="sprite.png" className={styles.quiet}>
            {`${width} x ${height}`}
          </a>
          {quiet("New photo", pick)}
          <Link href={`/sprite/${state.run}`} className={styles.quiet}>
            Its page
          </Link>
        </div>
      </>
    );
  }

  const input = (
    <input
      ref={picker}
      type="file"
      accept="image/*"
      multiple // only so that an iPhone's gallery has checkmarks, and a photo can be unselected. The first one is used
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
  const error = state.step === "error" && !making ? state.error : undefined;
  /** What the machine's key does next. After some refusals there is nothing to do. */
  const main = () => {
    if (checking || state.step === "unconfirmed") return { label: "One moment..." };
    const draw = { label: state.step === "warned" ? "Continue anyway" : "Make my sprite", costs: !!had, press: make };
    if (error === "locked") return { label: "Enter the code", press: () => location.reload() };
    if (error === "unavailable" || error === "too-many-failed") return undefined;
    return photo && !(error && PHOTO_PROBLEMS.includes(error)) ? draw : { label: "Choose a photo", press: pick };
  };
  let news: string | undefined;
  if (buying) news = "You're out of coins!";
  else if (checking) news = "One moment...";
  else if (making) news = "Drawing your sprite. This takes 20 to 30 seconds.";
  else if (stage === "arrive") news = "Your sprite is ready.";
  else if (state.step === "ready" && state.added) news = `${inCredits(state.added)} added.`;

  if (stage || output || checking || buying || state.step === "unconfirmed" || state.step === "warned" || state.step === "error" || (state.step === "ready" && !state.earlierFailed))
    return (
      <Machine account={account} counted news={news} face={output ? "output" : "input"} stage={stage} onDrop={take}>
        {output && state.step === "done" ? (
          <Output
            sign={sign}
            stage={stage}
            photo={photo}
            person={state.person}
            sprite={state.sprite}
            run={state.run}
            saved={state.saved}
            mainKey={saveKey}
            onNew={() => {
              if (!photo) return onNew();
              setOld(photo);
              setStage("unturn");
            }}
            creatures={creatures}
            arranged={arranged}
            drawnRef={drawn}
          />
        ) : (
          <Input
            sign={sign}
            stage={stage}
            photo={photo}
            old={old}
            left={had}
            spending={making && !!had}
            buying={buying}
            onBuying={forSale ? onBuying : undefined}
            onPack={(credits) => onPack?.(credits)}
            busy={checking || making}
            opening={checkout?.opening}
            problem={buying ? (checkout?.failed ? UNOPENED : undefined) : making ? undefined : said(state, groups)}
            main={main()}
            other={state.step === "warned" ? { label: "Choose another photo", press: pick } : undefined}
            mainKey={mainKey}
            onPick={pick}
            box={sprites?.length ? <SpritesBox sprites={sprites} /> : null}
          >
            <Privacy>
              <Line here={buying && account === "guest"}>
                Coins stay in this browser. <SignInLink /> to use them everywhere.
              </Line>
            </Privacy>
          </Input>
        )}
        {state.step === "done" && (stage === "fall" || stage === "arrive") ? <Entrance stage={stage} sprite={state.sprite} drawnRef={drawn} /> : null}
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

/** A line that slides up as it comes, and back down before it goes. */
export function Line({ here, children }: { here: boolean; children: ReactNode }) {
  const [stays, setStays] = useState(here);
  if (here !== stays && (here || isStill())) setStays(here);
  if (!stays) return null;
  return (
    <p className={machine.browser} data-leaves={!here || undefined} inert={!here} onAnimationEnd={() => setStays(here)}>
      {children}
    </p>
  );
}

/** The children stand in a line that keeps its room without them. So the page stays as tall as it was, and the machine, which it centers, where it was. */
export function Privacy({ children }: { children?: ReactNode }) {
  return (
    <div className={styles.privacy}>
      <div className={machine.shared}>
        <span className={styles.photos} aria-hidden="true" />
        {children}
      </div>
      <Policies />
    </div>
  );
}
