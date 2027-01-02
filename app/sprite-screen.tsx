"use client";

import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import type { CreatureSource } from "@/lib/creatures";
import type { Box } from "@/lib/jev";
import { inCredits } from "@/lib/pack";
import type { SpriteError, Warning } from "@/lib/sprite-api";
import { type Screen, tellFinished, tellVisit } from "@/lib/visit";
import type { Account } from "./account";
import styles from "./lineup/lineup.module.css";
import { GoBack } from "./go-back";
import { type Kept, SpritesBox } from "./machine/box";
import { Entrance } from "./machine/entrance";
import { Input } from "./machine/input";
import { Machine, type Sign } from "./machine/machine";
import { isMaking, isOutput, useMove } from "./machine/move";
import { type Arranged, Output } from "./machine/output";
import type { Picture } from "./machine/picture";
import type { Said } from "./machine/strip";
import { Policies } from "./policies";
import { Below } from "./sprite/[run]/below";

export type State =
  /** `added` is how many credits a payment just brought. */
  | { step: "ready"; added?: number }
  /** Back from paying, and the credits aren't there yet. */
  | { step: "unconfirmed" }
  /** The photo is on its way and is looked at. Nothing is used up yet. */
  | { step: "checking" }
  /** It may not work out, and the visitor decides. */
  | { step: "warned"; warning: Warning }
  // Without a run only on /screens.
  // `mine` means that it is of a press on this page.
  // `unsure` means that its start got no answer, so nobody knows yet whether it took anything.
  // `person` is where the chosen photo's nearest person is, when that is known.
  | { step: "drawing"; run?: string; mine?: boolean; unsure?: boolean; person?: Box }
  | { step: "done"; run: string; sprite: string; scaled?: string; /** The day it goes, if it goes. */ until?: string; saved: boolean; person?: Box }
  | { step: "error"; error: SpriteError; /** Seconds until a limit is over. */ wait?: number };

/** What came of a press on a pack key: the pack whose checkout is opening, or that none opened. */
export type Checkout = { opening?: number; failed?: boolean };

const PROBLEMS: Record<SpriteError, { title: string; text?: string }> = {
  // Every refusal says the same, so that nobody can try out what passes (issue #26).
  refused: { title: "We couldn't use that photo", text: "Try a clear photo of one adult." },
  failed: { title: "Failed to render the sprite.", text: "Please try again." },
  unchecked: { title: "Failed to render the sprite.", text: "Please try again." },
  "photo-limit": { title: "Too many photos at once." },
  unavailable: { title: "Sprites aren't available yet" },
  "too-large": { title: "That photo is too large", text: "Choose a smaller one." },
  "not-a-photo": { title: "That file isn't a photo", text: "Try a JPEG or PNG." },
  "free-used": { title: "The free sprite is used up." },
  "too-many": { title: "Our servers are overloaded right now, try again in a bit!" },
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
export const UNCONFIRMED: Said = { title: "Your coins aren't here yet.", text: "They show up once your payment is confirmed.", warns: true };
export const UNOPENED: Said = { title: "Checkout didn't open. Try again." };

/** What the strip above the keys says. */
function said(state: State, groups?: boolean): Said | undefined {
  if (state.step === "unconfirmed") return UNCONFIRMED;
  if (state.step === "warned") return { ...WARNINGS[state.warning], ...(groups && state.warning === "several-people" && { text: WITH_GROUPS[state.warning] }), warns: true };
  if (state.step !== "error") return undefined;
  const problem = PROBLEMS[state.error] ?? PROBLEMS.refused; // a drawing that failed before issue #26 can have a reason that is gone
  const { title, text } = groups && problem === PROBLEMS.refused ? { ...problem, text: WITH_GROUPS.refused } : problem;
  return { title, text: [text, state.wait && `Try again in ${inWords(state.wait)}.`].filter(Boolean).join(" ") };
}

/** Its name for lib/visit.ts. */
function screenOf({ step }: State, { output, making, taken, buying, dialog, photo }: Record<"output" | "making" | "taken" | "buying" | "dialog" | "photo", boolean>): Screen {
  if (output) return "finished";
  if (dialog) return "packs dialog";
  if (buying) return "packs";
  if (step === "checking" || (making && !taken && step !== "drawing" && step !== "done")) return "checking"; // turned down, and the machine is still on its way
  if (making || step === "drawing") return "drawing";
  if (step === "warned") return step;
  if (step === "error") return "problem";
  if (step === "unconfirmed") return "waiting for coins";
  return photo ? "photo" : "start";
}

function inWords(seconds: number): string {
  const [count, unit] = seconds < 3600 ? [Math.ceil(seconds / 60), "minute"] : [Math.ceil(seconds / 3600), "hour"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

type Props = {
  account?: Account;
  /** The machine shows a member's coins itself, so the header doesn't. Not where it opens on the finished sprite. */
  counted?: boolean;
  state: State;
  /** Somebody else makes the sprite or has made it, so there are no keys or coins of theirs, and nothing to delete. */
  theirs?: boolean;
  /** A drawing failed, and the machine has closed again. */
  onFailed?: () => void;
  /** The chosen photo's address in the browser. */
  photo?: string;
  /** How many sprites this visitor can still make: the free one while they have it, and their credits. Unknown when the database didn't answer. */
  left?: number;
  /** The last drawing failed and gave its credit or free sprite back, which `left` doesn't count yet. */
  cameBack?: boolean;
  /** Whether credits can be bought. */
  forSale: boolean;
  /** The machine shows the pack keys. */
  buying?: boolean;
  /** The packs are in a dialog over it, for somebody who has coins left. */
  dialog?: boolean;
  checkout?: Checkout;
  /** Takes the pack keys out or opens the dialog, or puts them away. `by` is what was pressed for them. */
  onBuying?: (buying: boolean, by?: "make key" | "coin slot") => void;
  /** Goes to pay for the pack of so many credits. */
  onPack?: (credits: number) => void;
  /** Whether group sprites are on (lib/groups.ts), which only the server knows. */
  groups?: boolean;
  mainKey?: RefObject<HTMLButtonElement | null>;
  /** The key that saves the sprite. */
  saveKey?: RefObject<HTMLAnchorElement | null>;
  /** Without it no photo can be dropped here. */
  onPhoto?: (file: File) => void;
  /** One was dropped on the finished sprite or while the machine moves. `onPhoto` gets it once the machine is back. */
  onDropped?: (file: File) => void;
  /** The finished sprite is to go. `onNew` or `onPhoto` follows once it has gone. */
  onLeave?: () => void;
  /** Back to a machine without a photo. */
  onNew: () => void;
  onMake: () => void;
  /** The sprite was opened from the box under the last page's machine. */
  opened?: boolean;
  creatures?: CreatureSource;
  /** For /screens: the kind of sprite on the sign, and buddies that are there already. */
  arranged?: Arranged;
  sign?: Sign;
  /** What this visitor has made and what is being made, the newest first. */
  sprites?: Kept[];
};

/** The home page in each of its states, and a sprite's own page. /screens shows them all with made-up ones. */
export function SpriteScreen({ account, counted = true, state, theirs, onFailed, photo, left, cameBack, forSale, groups, buying = false, dialog = false, checkout, onBuying, onPack, mainKey, saveKey, onPhoto, onDropped, onLeave, onNew, onMake, opened, creatures, arranged, sign, sprites }: Props) {
  // What was left when a button that draws was pressed, null when that was unknown, and which photo went away with "New photo".
  const [before, setBefore] = useState<number | null>();
  const [old, setOld] = useState<string>();
  const [picker, setPicker] = useState<HTMLInputElement | null>(null);
  const drawn = useRef<Picture>(undefined); // on the finished screen
  const dropped = useRef<File>(undefined); // for when the machine is back, without a sprite
  const drawing = state.step === "drawing";
  const checking = state.step === "checking";
  const [stage, setStage] = useMove({
    answer: state.step === "done" ? state : drawing || checking ? undefined : "none",
    waits: drawing,
    saveKey,
    onNew,
    onRest: (last) => {
      if (!dropped.current) return;
      if (last === "arrive" && photo) return leave(); // it was dropped as the sprite came
      onPhoto?.(dropped.current);
      dropped.current = undefined;
    },
  });
  // The coin goes in soon after the press, while the photo is still looked at, and comes back out of the slot when that finds a reason not to draw. Only a drawing takes one, so the count waits for that.
  const [taken, setTaken] = useState(drawing);
  const [step, setStep] = useState(state.step);
  if (step !== state.step) {
    setStep(state.step);
    if (checking) setStage("asked");
    if (checking || drawing) setTaken(state.step === "drawing" && !state.unsure);
  }
  const failed = useEffectEvent(() => onFailed?.());
  const closed = state.step === "error" && !stage;
  useEffect(() => {
    if (closed) failed();
  }, [closed]);
  const pick = () => {
    tellVisit("photo chooser opened");
    picker?.click();
  };
  /** The finished sprite goes back to its photo first, which is what stands on the machine that takes the next one. */
  const leave = () => {
    setOld(photo);
    setStage("unturn");
  };
  const take = (file: File | undefined) => {
    if (!file || drawing || checking || buying || dialog || !onPhoto) return;
    if (dropped.current) return; // only the first counts
    const goes = state.step === "done" && !!photo;
    if (!stage && !goes) return onPhoto(file);
    dropped.current = file;
    onDropped?.(file);
    if (goes) onLeave?.(); // even while the sprite still comes, because a link pressed after the drop has to win
    if (!stage) leave();
  };
  const making = isMaking(stage);
  const had = (making || cameBack) && before !== undefined ? (before ?? undefined) : left;
  const make = () => {
    const buys = had === 0 && forSale; // nothing to spend, so nothing is sent either
    tellVisit("make pressed", { leads_to: buys ? "packs" : "drawing" });
    if (buys) return onBuying?.(true, "make key");
    setBefore(had ?? null);
    onMake();
  };
  const input = (
    <input
      ref={setPicker}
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
  const output = stage ? isOutput(stage) : state.step === "done";
  const error = state.step === "error" && !making ? state.error : undefined;
  const seen = screenOf(state, { output, making, taken, buying, dialog, photo: !!photo });
  const tell = useEffectEvent(() => (seen === "finished" ? tellFinished(!!photo) : tellVisit("screen seen", { screen: seen })));
  useEffect(() => tell(), [seen]);
  /** What the machine's key does next. After some refusals there is nothing to do. */
  const main = () => {
    if (checking || state.step === "unconfirmed") return { label: "One moment..." };
    const draw = { label: state.step === "warned" ? "Continue anyway" : "Make my sprite", long: state.step === "warned", costs: !!had, press: make };
    if (error === "unavailable" || error === "too-many-failed") return undefined;
    return photo && !(error && PHOTO_PROBLEMS.includes(error)) ? draw : { label: "Choose a photo", press: pick };
  };
  let news: string | undefined;
  if (buying) news = "You're out of coins!";
  else if (checking) news = "One moment...";
  else if (making && (drawing || state.step === "done")) news = "Drawing your sprite. This takes 20 to 30 seconds.";
  else if (stage === "arrive") news = "Your sprite is ready.";
  else if (state.step === "ready" && state.added) news = `${inCredits(state.added)} added.`;

  return (
    <Machine account={account} counted={counted} news={news} face={output ? "output" : "input"} stage={stage} onDrop={onPhoto && take}>
      {output && state.step === "done" ? (
        <Output
          sign={sign}
          stage={stage}
          photo={photo}
          person={state.person}
          sprite={state.sprite}
          saved={state.saved}
          mainKey={saveKey}
          opened={opened}
          onNew={theirs ? undefined : photo ? () => (onLeave?.(), leave()) : onNew}
          creatures={creatures}
          arranged={arranged}
          drawnRef={drawn}
        >
          <Below run={state.run} until={state.until} theirs={theirs} account={account} />
        </Output>
      ) : (
        <Input
          head={opened ? <GoBack /> : undefined}
          watched={theirs}
          sign={sign}
          stage={stage}
          photo={photo}
          old={old}
          left={had}
          spending={making && stage !== "asked" && !!had}
          taken={taken}
          buying={buying && !stage}
          onBuying={forSale ? onBuying : undefined}
          dialog={{ open: dialog, problem: checkout?.failed ? UNOPENED : undefined }}
          onPack={(credits) => onPack?.(credits)}
          busy={checking || making}
          opening={checkout?.opening}
          problem={buying ? (checkout?.failed ? UNOPENED : undefined) : making ? undefined : said(state, groups)}
          main={main()}
          mainKey={mainKey}
          onPick={pick}
          box={sprites?.length ? <SpritesBox sprites={sprites} /> : null}
        >
          <Privacy />
        </Input>
      )}
      {state.step === "done" && (stage === "fall" || stage === "arrive") ? <Entrance stage={stage} sprite={state.sprite} drawnRef={drawn} /> : null}
      {input}
    </Machine>
  );
}

/** The links under the machine, below an empty line. The machine is centered with it, so without that line it would move. */
export function Privacy() {
  return (
    <div className={styles.privacy}>
      <span className={styles.photos} aria-hidden="true" />
      <Policies />
    </div>
  );
}
