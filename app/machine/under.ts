import { type RefObject, useLayoutEffect, useRef } from "react";
import { useLook } from "../lineup/lineup";
import { closes, CUT } from "./hand-over";
import styles from "./machine.module.css";
import type { Stage } from "./move";
import { isStill, settle } from "./reshape";

/** While a sprite is drawn, the box is away. Its room stays, so nothing moves up (box.module.css). */
const isAway = (stage?: Stage) => ["blank", "opening", "waiting", "fall"].includes(stage!);
/** How long the box takes to close or to open, in milliseconds. */
const SHUTS = 560;
/** How deep the machine's shadow is. */
const SHADOW = 10;

/** What stands under the machine goes and comes with its stages: the box closes and opens again, and the words on the grass go up behind the machine's lower edge and come down from there. */
export function useUnder(place: RefObject<HTMLElement | null>, stage?: Stage) {
  const { look } = useLook();
  const before = useRef<Stage | "rest">(undefined);
  const shuts = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const was = before.current;
    const now = (before.current = stage ?? "rest");
    if (was === now || isStill()) return;
    const machine = place.current!;
    const next = machine.nextElementSibling as HTMLElement | null;
    const box = next?.matches("section") && !next.ariaHidden ? next : undefined; // not the last page's, on its way out
    const goes = isAway(stage) && !!was && !isAway(was as Stage);
    const comes = !isAway(stage) && (was ? isAway(was as Stage) : stage === "unarrive");
    if (box && (goes || comes)) {
      if (shuts.current.length) shuts.current.forEach((one) => one.reverse());
      else {
        const all = (shuts.current = closes(box, comes, SHUTS, SHUTS));
        Promise.all(all.map((one) => one.finished)).then(
          () => {
            all.forEach((one) => one.cancel());
            shuts.current = [];
            delete box.dataset.shuts;
          },
          () => {}, // the page went away meanwhile
        );
      }
    }
    const words = [...machine.parentElement!.children].find((one): one is HTMLElement => one.matches(`.${styles.below}`) && !one.querySelector("nav")); // the links to the policies stand in the page's corner
    const half = look.swap / 2;
    if (words && stage === "unturn") words.animate(tuck(words, machine), { duration: half, fill: "forwards" });
    if (words && !was && stage === "arrive") settle(words, tuck(words, machine), { duration: half, delay: look.travel - half / 2, direction: "reverse" });
  }, [place, stage, look]);
}

/** Their way up until the machine's lower edge has cut off the last of them. */
function tuck(words: HTMLElement, machine: HTMLElement): Keyframe[] {
  const [own, above] = [words.getBoundingClientRect(), machine.getBoundingClientRect()];
  const gap = own.y - above.bottom - SHADOW;
  const steps = 16;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const at = i / steps;
    const up = (own.height + gap) * at * at * (3 - 2 * at);
    return { transform: `translateY(${-up}px)`, clipPath: `inset(${Math.max(up - gap + CUT, 0)}px 0 0)` };
  });
}
