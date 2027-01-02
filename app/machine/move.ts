import { type RefObject, useEffect, useEffectEvent, useState } from "react";
import { flushSync } from "react-dom";
import type { Look } from "@/lib/look";
import { load } from "../lineup/figure";
import { useLook } from "../lineup/lineup";
import { isStill } from "./reshape";

/** The way from the key's press to the finished sprite, and back. At rest there is no stage. */
export type Stage =
  | "asked" // the photo is sent, and the coin still lies there. A photo that is turned down by now leaves it there
  | "pressed" // the coin goes in, and the check of the photo may still run
  | "blank" // the sign shows the bar, and the examples flip over to blank tiles
  | "opening" // the machine grows, and the tiles become the sprite's one box
  | "waiting" // until the answer comes
  | "fall" // the sprite falls into the box, and the keys flip away
  | "arrive" // it travels to its place on the finished screen, whose controls come in (entrance.tsx)
  // After "New photo":
  | "unturn" // the controls and the keys go
  | "unarrive" // the picture becomes the small photo again, and the machine closes round it (back.ts)
  // After a drawing without a sprite:
  | "closing"
  // After a photo that was turned down before the machine grew:
  | "back"; // the keys and the coin come back

export const isMaking = (stage?: Stage) => ["asked", "pressed", "blank", "opening", "waiting", "fall"].includes(stage!);
/** Whether the machine with the sprite is on screen, the one it grows into. */
export const isOutput = (stage?: Stage) => stage === "arrive" || stage === "unturn";
/** Whether the machine that takes the photo has grown to show the photo beside one box. The finished sprite's machine is taller still, for the options. */
export const isOpen = (stage?: Stage) => ["opening", "waiting", "fall"].includes(stage!);

/** When the last control of the finished screen is in, from the start of the sprite's travel. It has nine of them, or eight without the buddies. */
export const controlsIn = ({ travel, controlsAt, stagger, control }: Look) => Math.max(travel, controlsAt + 8 * stagger + control);

/** How much longer the finished screen counts as arriving. */
export const SPARE = 700;

/** How long a stage lasts. Waiting has no end of its own. */
const TIMES: Record<Exclude<Stage, "waiting">, (look: Look) => number> = {
  asked: (look) => look.coinAt,
  pressed: (look) => look.signAt,
  blank: (look) => look.growAt - look.signAt,
  opening: (look) => look.grow,
  fall: (look) => (isStill() ? look.swap / 2 : look.fall + look.rest),
  // With time for a picture that takes a moment to load.
  arrive: (look) => (isStill() ? look.swap / 2 + look.optionsAt + look.options : controlsIn(look) + SPARE),
  unturn: (look) => look.swap / 2,
  unarrive: (look) => look.swap,
  closing: (look) => (look.grow * look.back) / 100,
  back: (look) => look.swap / 2,
};

/** How the drawing went: its sprite's address, or that there is none. */
export type Answer = { sprite: string } | "none";

/** The stage after this one. An answer that comes early waits for the machine to be ready for it, but one without a sprite keeps it from growing at all. */
export function nextStage(stage: Stage, answer?: Answer): Stage | undefined {
  switch (stage) {
    case "asked":
      return answer === "none" ? undefined : "pressed";
    case "pressed":
      return answer === "none" ? undefined : "blank";
    case "blank":
      return answer === "none" ? "back" : "opening";
    case "opening":
      return "waiting";
    case "waiting":
      return !answer ? "waiting" : answer === "none" ? "closing" : "fall";
    case "fall":
      return "arrive";
    case "unturn":
      return "unarrive";
    default:
      return undefined;
  }
}

type Props = {
  /** Undefined until it is known. */
  answer?: Answer;
  /** Whether a drawing runs without a stage, as when the page opens on the wait. */
  waits: boolean;
  saveKey?: RefObject<HTMLAnchorElement | null>;
  onNew: () => void;
  /** The machine is at rest again after its last stage. */
  onRest: (last: Stage) => void;
};

/** Takes the machine from stage to stage. */
export function useMove({ answer, waits, saveKey, onNew, onRest }: Props) {
  const { look } = useLook();
  const [stage, setStage] = useState<Stage | undefined>(waits ? "waiting" : undefined);
  if (waits && !stage) setStage("waiting");

  const go = useEffectEvent(() => {
    const next = nextStage(stage!, answer);
    const focused = document.activeElement;
    // The photo goes in the same step, because the machine starts its move from here and React would replace it halfway.
    flushSync(() => {
      setStage(next);
      if (stage === "unturn") onNew();
      if (!next) onRest(stage!);
    });
    // The pressed key can be gone, and the keyboard's place with it: on to the sprite's first key.
    if (!focused?.isConnected) saveKey?.current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (!stage || stage === "waiting") return;
    const timer = setTimeout(() => go(), TIMES[stage](look));
    return () => clearTimeout(timer);
  }, [stage, look]);

  const sprite = typeof answer === "object" ? answer.sprite : undefined;
  // A photo that is turned down before anything has moved has nothing to wait for either.
  const due = (stage === "waiting" && answer !== undefined) || (stage === "asked" && answer === "none");
  useEffect(() => {
    if (!due) return;
    let gone = false;
    // The picture is there before it falls into the box.
    (sprite ? load(sprite) : Promise.resolve()).then(() => gone || go());
    return () => {
      gone = true;
    };
  }, [due, sprite]);

  return [stage, setStage] as const;
}
