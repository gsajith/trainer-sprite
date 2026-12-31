import { type RefObject, useEffect, useEffectEvent, useState } from "react";
import { flushSync } from "react-dom";
import type { Look } from "@/lib/look";
import { load } from "../lineup/figure";
import { useLook } from "../lineup/lineup";
import { isStill } from "./reshape";

/** The way from the key's press to the finished sprite, and back. At rest there is no stage. */
export type Stage =
  | "pressed" // the coin goes in
  | "blank" // the sign shows the bar, and the examples flip over to blank tiles
  | "opening" // the machine grows, and the tiles become the sprite's one box
  | "waiting" // until the answer comes
  | "fall" // the sprite falls into the box, and the keys flip away
  | "arrive" // it travels to its place on the finished screen, whose controls come in (entrance.tsx)
  // After "New photo":
  | "unturn" // the controls and the keys go
  | "unarrive" // the picture becomes the small photo again, and the machine closes round it (back.ts)
  // After a failed drawing:
  | "closing";

export const isMaking = (stage?: Stage) => ["pressed", "blank", "opening", "waiting", "fall"].includes(stage!);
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
  pressed: (look) => look.signAt,
  blank: (look) => look.growAt - look.signAt,
  opening: (look) => look.grow,
  fall: (look) => (isStill() ? look.swap / 2 : look.fall + look.rest),
  // With time for a picture that takes a moment to load.
  arrive: (look) => (isStill() ? look.swap / 2 + look.optionsAt + look.options : controlsIn(look) + SPARE),
  unturn: (look) => look.swap / 2,
  unarrive: (look) => look.swap,
  closing: (look) => (look.grow * look.back) / 100,
};

/** How the drawing went: its sprite's address, or that it failed. Or that an earlier drawing comes first, which this machine doesn't show. */
export type Answer = { sprite: string } | "failed" | "earlier";

/** The stage after this one. An answer that comes early waits for the machine to be ready for it, but one without a sprite keeps it from growing at all. */
export function nextStage(stage: Stage, answer?: Answer): Stage | undefined {
  if (isMaking(stage) && answer === "earlier") return undefined;
  switch (stage) {
    case "pressed":
      return answer === "failed" ? undefined : "blank";
    case "blank":
      return answer === "failed" ? undefined : "opening";
    case "opening":
      return "waiting";
    case "waiting":
      return !answer ? "waiting" : answer === "failed" ? "closing" : "fall";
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
  /** Whether a drawing runs without a stage, as when /screens opens on the wait. */
  waits: boolean;
  saveKey?: RefObject<HTMLAnchorElement | null>;
  words?: RefObject<HTMLDivElement | null>;
  onNew: () => void;
};

/** Takes the machine from stage to stage. */
export function useMove({ answer, waits, saveKey, words, onNew }: Props) {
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
    });
    // The pressed key can be gone, and the keyboard's place with it: on to the sprite's first key, or to the words about an earlier drawing.
    if (!focused?.isConnected) (saveKey?.current ?? words?.current)?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (!stage || stage === "waiting") return;
    const timer = setTimeout(() => go(), TIMES[stage](look));
    return () => clearTimeout(timer);
  }, [stage, look]);

  const sprite = typeof answer === "object" ? answer.sprite : undefined;
  const known = answer !== undefined;
  useEffect(() => {
    if (stage !== "waiting" || !known) return;
    let gone = false;
    // The picture is there before it falls into the box.
    (sprite ? load(sprite) : Promise.resolve()).then(() => gone || go());
    return () => {
      gone = true;
    };
  }, [stage, sprite, known]);

  return [stage, setStage] as const;
}
