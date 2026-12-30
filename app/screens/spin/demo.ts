import type { RefObject } from "react";
import { LOOK } from "@/lib/look";
import type { SpritePlace } from "@/lib/scene";
import { controlsIn } from "../../machine/move";
import type { Picture } from "../../machine/picture";
import { isStill } from "../../machine/reshape";

/** One thing that the edit pass does: when, in milliseconds since the take began, and the middle of what it presses or drags, in the window. The first one is the photo, with its left upper corner and its size. */
export type Step = { t: number; x: number; y: number; width?: number; height?: number; what: string };
declare global {
  interface Window {
    /** For whoever draws a pointer over the recording. */
    __take?: Step[];
  }
}

/** The finished screen rests for so long once its controls are in, and then between two steps. */
const HOLD = 800;
const APART = 700;
/** How long the slider and the way over the photo take, and the bar on the key (demo.module.css). */
const DRAG = 700;
const SAVES = 800;
/** Where the buddy stands that `creature` in the address names. */
export const BUDDY: SpritePlace = { x: 0.24, y: 0.76, times: 6 };
/** Where the sprite lands, a quarter as high as the photo, and where it ends, at half. It lands so high that its feet stay on the photo while it grows. */
export const LANDS: SpritePlace = { x: 0.76, y: 0.74, times: 4 };
const END: SpritePlace = { x: 0.62, y: 0.66, times: 8 };

const find = (name: string) => document.querySelector<HTMLInputElement>(`[data-finished] [aria-label="${name}"]`)!;
const saveKey = () => document.querySelector<HTMLElement>('a[download="spritebooth.png"]')!;

/** Sets a slider of the finished screen. React hears of a value only through the browser's own setter. */
function slide(slider: HTMLInputElement, value: number) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, String(value));
  slider.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Presses a key of the finished screen, and shows it. */
function press(key: HTMLElement) {
  const down = { transform: "translateY(5px)", boxShadow: "0 0 0 transparent" };
  if (!isStill()) key.animate([{}, { ...down, offset: 0.25 }, { ...down, offset: 0.7 }, {}], 260);
  key.click();
}

/** The keys for a recording by hand: 0 to 3 for the outline, S for the shadow, P to save the picture. */
export function byHand(name: string) {
  if (name === "s") press(find("Shadow"));
  if (name === "p") press(saveKey());
  if (/^[0-3]$/.test(name)) slide(find("Outline"), Number(name));
}

/** Edits the picture by itself and saves it, at the same moments in every recording. `began` is when the take did, `drawn` is what the picture shows, and `mark` switches the marks around the sprite, which are there from the first edit until the save. */
export function playEdits(began: number, drawn: RefObject<Picture | undefined>, mark: (on: boolean) => void): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let frame = 0;
  const steps = (window.__take = [] as Step[]);
  const note = (what: string, x: number, y: number, size?: { width: number; height: number }) => {
    const [t, left, top, width, height] = [performance.now() - began, x, y, size?.width, size?.height].map((one) => one && Math.round(one));
    steps.push({ t: t!, x: left!, y: top!, ...(size && { width, height }), what });
  };
  const photo = () => document.querySelector<HTMLCanvasElement>("[data-finished] canvas")!;

  /** Calls `step` in every frame with how far along it is, slow at both ends. */
  function glide(step: (at: number) => void, end: () => void) {
    const start = performance.now();
    const go = () => {
      const at = Math.min((performance.now() - start) / DRAG, 1);
      step((1 - Math.cos(Math.PI * at)) / 2);
      if (at < 1) frame = requestAnimationFrame(go);
      else end();
    };
    go();
  }

  function scale() {
    const slider = find("Scale sprite");
    const [from, least, most] = [slider.valueAsNumber, Number(slider.min), Number(slider.max)];
    const thumb = (what: string) => {
      const { left, top, width, height } = slider.getBoundingClientRect();
      const half = (13 * width) / slider.offsetWidth; // of the thumb, which stays within the slider
      note(what, left + half + ((slider.valueAsNumber - least) / (most - least)) * (width - 2 * half), top + height / 2);
    };
    thumb("sprite size, from");
    mark(true);
    glide(
      (at) => slide(slider, from + (END.times - from) * at),
      () => thumb("sprite size, to"),
    );
  }

  function drag() {
    const canvas = photo();
    const { place } = drawn.current!.stickers.at(-1)!;
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const at = (part: number) => ({ clientX: left + (place.x + (END.x - place.x) * part) * width, clientY: top + (place.y + (END.y - place.y) * part) * height });
    const send = (type: string, part: number) => canvas.dispatchEvent(new PointerEvent(type, { ...at(part), pointerId: 1, buttons: type === "pointerup" ? 0 : 1, bubbles: true }));
    canvas.setPointerCapture = () => {}; // the browser has no such pointer to capture
    note("sprite, from", at(0).clientX, at(0).clientY);
    send("pointerdown", 0);
    glide(
      (part) => send("pointermove", part),
      () => {
        send("pointerup", 1);
        note("sprite, to", at(1).clientX, at(1).clientY);
      },
    );
  }

  function save() {
    const key = saveKey();
    const { left, top, width, height } = key.getBoundingClientRect();
    note("save", left + width / 2, top + height / 2);
    press(key);
    mark(false);
    key.dataset.saving = "true";
    key.style.setProperty("--saves", `${SAVES}ms`);
  }

  const edits: [number, () => void][] = [
    [0, scale],
    [DRAG + APART, drag],
    [2 * (DRAG + APART), save],
  ];
  // The key is as wide as the machine here, and from the side it would come from outside of it. A moment later, because in development the entrance (entrance.tsx) starts twice.
  const rise = () => {
    for (const { effect } of saveKey().getAnimations()) (effect as KeyframeEffect).setKeyframes([{ transform: "translateY(20%) scale(0.92)", opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "none", opacity: 1 }]);
  };
  timers.push(setTimeout(rise));
  const landed = controlsIn(LOOK);
  const picture = () => {
    const { left, top, width, height } = photo().getBoundingClientRect();
    note("photo", left, top, { width, height });
  };
  timers.push(setTimeout(picture, landed));
  for (const [at, edit] of edits) timers.push(setTimeout(edit, landed + HOLD + at));
  return () => {
    timers.forEach(clearTimeout);
    mark(false);
    cancelAnimationFrame(frame);
  };
}
