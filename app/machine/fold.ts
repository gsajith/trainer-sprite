/** One step of the examples to the right takes this long, and starts this long after the last one. */
export const FOLD = 850;
export const EVERY = 3600;

const FRAMES = 18;
/** How far a tile is turned when its edge can't be told from nothing, in degrees. */
const GONE = 88;

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const angle = (cosine: number) => (Math.acos(Math.min(Math.max(cosine, 0), 1)) * 180) / Math.PI;

/**
 * The step as keyframes, evenly spaced and already eased. All tiles slide one place to the right. The one that arrives on the left hinges on its right edge,
 * and its left edge comes forward. The one that leaves on the right hinges on its left edge, and its right edge swings away from the viewer.
 */
export function fold(width: number, gap: number) {
  const step = width + gap;
  const at = Array.from({ length: FRAMES + 1 }, (_, i) => ease(i / FRAMES));
  const slide = (x: number) => `translateX(${x}px)`;
  const turned = (x: number, degrees: number): Keyframe => ({ transform: `${slide(x)} perspective(700px) rotateY(${degrees}deg)`, opacity: Math.abs(degrees) > GONE ? 0 : 1 });
  return {
    stays: at.map((p): Keyframe => ({ transform: slide(-(1 - p) * step) })),
    arrives: at.map((p) => ({ ...turned(-(1 - p) * step, -angle((p * step - gap) / width)), transformOrigin: "100% 50%" })),
    // It stands in the last place, where it was, and slides out of it.
    leaves: at.map((p) => ({ ...turned(p * step, angle(1 - (p * step) / width)), transformOrigin: "0 50%" })),
  };
}
