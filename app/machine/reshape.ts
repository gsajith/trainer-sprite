import type { Box } from "@/lib/scene";

/** The browser's own names for a smooth start and stop, as the flips in the styles have them. */
const SMOOTH = "cubic-bezier(0.45, 0, 0.55, 1)";
export const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What a part's `transform` is right now. */
export const matrixOf = (part: Element) => new DOMMatrix(getComputedStyle(part).transform);

/** How the machine goes from the wait to the finished sprite and back. The styles have it as `--soft`. */
export const SOFT = "cubic-bezier(0.4, 0, 0.2, 1)";

/** Moves a part of the page's flow to where it stands, by its `left` and `top`. Safari starts a `translate` a frame later than the heights that it has to go with. */
export function shift(part: HTMLElement, x: number, y: number, how: KeyframeAnimationOptions): Animation {
  part.style.position = "relative";
  const back = () => void (part.style.position = "");
  const move = settle(part, { left: [`${x}px`, "0px"], top: [`${y}px`, "0px"] }, how);
  move.finished.then(back, back);
  return move;
}

/** Where a part stands in its parent once it has moved there: `offsetTop` counts what `shift` or a style's `top` still moves it by. */
export function restOf(part: HTMLElement): { x: number; y: number } {
  const { position, left, top } = getComputedStyle(part);
  const by = (from: string) => (position === "relative" && parseFloat(from)) || 0;
  return { x: part.offsetLeft - by(left), y: part.offsetTop - by(top) };
}

/** When `SOFT` has got so far, in parts of its time. */
export function softly(far: number): number {
  let [low, high] = [0, 1]; // along the curve
  for (let i = 0; i < 20; i++) {
    const t = (low + high) / 2;
    if (3 * (1 - t) * t * t + t ** 3 < far) low = t;
    else high = t;
  }
  return 1.2 * (1 - low) ** 2 * low + 0.6 * (1 - low) * low * low + low ** 3;
}

/** Moves a part to where it stands. Safari can show a move that has just ended as it began, for one frame. So this one holds its end until it is taken away. */
export function settle(part: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes, how: KeyframeAnimationOptions): Animation {
  const move = part.animate(frames, { ...how, fill: "both" });
  move.finished.then(
    () => move.cancel(),
    () => {}, // it was taken away before
  );
  return move;
}

const box = (part: HTMLElement) => ({
  left: `${part.offsetLeft}px`,
  top: `${part.offsetTop}px`,
  width: `${part.offsetWidth}px`,
  height: `${part.offsetHeight}px`,
  borderWidth: getComputedStyle(part).borderTopWidth,
});

/** The tiles share the open screen's one box, each with a third of it, so that the gaps between them close as slowly as the rest moves. They overlap a little, which hides their round corners. */
const LAP = 10;
const shared = ([photo, ...tiles]: ReturnType<typeof box>[]) => [
  photo,
  ...tiles.map((tile, i) => {
    const third = parseFloat(tile.width) / tiles.length;
    const before = i ? LAP : 0;
    return { ...tile, left: `${parseFloat(tile.left) + i * third - before}px`, width: `${third + before + (i < tiles.length - 1 ? LAP : 0)}px` };
  }),
];

/** Moves the screen and what is on it from the one layout to the other. The styles know both, so only the way between them is measured. */
export function reshape(screen: HTMLElement, open: boolean, time: number) {
  const before = screen.dataset.open;
  if (before === String(open)) return;
  const parts = [...screen.querySelectorAll<HTMLElement>("[data-part]")].filter((part) => part.offsetParent); // a phone shows only two of the three examples
  screen.getAnimations().forEach((move) => move.finish()); // the flip from the finished sprite can still be shrinking it, which would spoil the measuring
  const from = { height: screen.offsetHeight, parts: parts.map(box) };
  screen.dataset.open = String(open);
  if (before === undefined) return; // as it came in
  if (isStill()) return void screen.animate({ opacity: [0, 1] }, 300);
  const to = { height: screen.offsetHeight, parts: parts.map(box) };
  const [first, last] = open ? [from.parts, shared(to.parts)] : [shared(from.parts), to.parts];
  const how: KeyframeAnimationOptions = { duration: time, easing: SMOOTH, fill: "both" };
  screen.dataset.moving = "";
  const moves = [screen.animate({ height: [`${from.height}px`, `${to.height}px`] }, how), ...parts.map((part, i) => part.animate([first[i], last[i]], how))];
  Promise.all(moves.map((move) => move.finished)).then(
    () => {
      delete screen.dataset.moving;
      moves.forEach((move) => move.cancel());
    },
    () => {}, // the screen went away meanwhile
  );
}

/** Where a part stands in the machine, in the machine's own pixels: the video on /screens draws the page larger. */
export function boxIn(part: HTMLElement, machine: HTMLElement): Box {
  const [inner, outer] = [part.getBoundingClientRect(), machine.getBoundingClientRect()];
  const scale = outer.width / machine.offsetWidth;
  return { x: (inner.x - outer.x) / scale, y: (inner.y - outer.y) / scale, width: inner.width / scale, height: inner.height / scale };
}
