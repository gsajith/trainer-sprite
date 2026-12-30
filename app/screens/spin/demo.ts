import { LOOK } from "@/lib/look";
import { controlsIn } from "../../machine/move";
import { isStill } from "../../machine/reshape";

/** One thing that the edit pass does: when, in milliseconds since the take began, and the middle of what it presses or drags, in the window. */
export type Step = { t: number; x: number; y: number; what: string };
declare global {
  interface Window {
    /** For whoever draws a pointer over the recording. */
    __take?: Step[];
  }
}

/** The finished screen rests for so long once its controls are in, and then between two steps. */
const HOLD = 800;
const APART = 700;
/** How long the slider takes, and how much larger the sprite gets. Any larger and its feet leave the picture. */
const DRAG = 600;
const LARGER = 1.2;

const find = (name: string) => document.querySelector<HTMLElement>(`[data-finished] [aria-label="${name}"]`)!;
const saveKey = () => document.querySelector<HTMLElement>('a[download="spritebooth.png"]')!;

/** Presses a key of the finished screen, and shows it. */
export function press(key: HTMLElement) {
  const down = { transform: "translateY(5px)", boxShadow: "0 0 0 transparent" };
  if (!isStill()) key.animate([{}, { ...down, offset: 0.25 }, { ...down, offset: 0.7 }, {}], 260);
  key.click();
}

/** The keys for a recording by hand: 0 to 3 for the outline, S for the shadow, P to save the picture. */
export function keyFor(name: string): HTMLElement | null {
  if (name === "s") return find("Shadow");
  if (name === "p") return saveKey();
  return /^[0-3]$/.test(name) ? find(`Outline ${name}`) : null;
}

/** Edits the picture by itself and saves it, at the same moments in every recording. `began` is when the take did. */
export function playEdits(began: number): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let frame = 0;
  const steps = (window.__take = [] as Step[]);
  const note = (what: string, x: number, y: number) => steps.push({ t: Math.round(performance.now() - began), x: Math.round(x), y: Math.round(y), what });
  const pressed = (what: string, key: HTMLElement) => {
    const { left, top, width, height } = key.getBoundingClientRect();
    note(what, left + width / 2, top + height / 2);
    press(key);
  };

  function drag() {
    const slider = find("Size of the sprite") as HTMLInputElement;
    const [from, least, most] = [slider.valueAsNumber, Number(slider.min), Number(slider.max)];
    const to = Math.min(from * LARGER, most);
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; // React hears of a value only through the browser's own setter
    const thumb = (what: string) => {
      const { left, top, width, height } = slider.getBoundingClientRect();
      const half = (13 * width) / slider.offsetWidth; // of the thumb, which stays within the slider
      note(what, left + half + ((slider.valueAsNumber - least) / (most - least)) * (width - 2 * half), top + height / 2);
    };
    thumb("sprite size, from");
    const start = performance.now();
    const go = () => {
      const at = Math.min((performance.now() - start) / DRAG, 1);
      set.call(slider, String(from + (to - from) * (1 - Math.cos(Math.PI * at)) * 0.5));
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      if (at < 1) frame = requestAnimationFrame(go);
      else thumb("sprite size, to");
    };
    go();
  }

  const edits: [number, () => void][] = [
    [0, () => pressed("outline 3", find("Outline 3"))],
    [APART, () => pressed("shadow off", find("Shadow"))], // it starts on
    [2 * APART, () => pressed("shadow on", find("Shadow"))],
    [3 * APART, drag],
    [4 * APART + DRAG, () => pressed("save", saveKey())],
  ];
  for (const [at, edit] of edits) timers.push(setTimeout(edit, controlsIn(LOOK) + HOLD + at));
  return () => {
    timers.forEach(clearTimeout);
    cancelAnimationFrame(frame);
  };
}
