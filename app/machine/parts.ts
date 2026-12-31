const rect = (part: Element) => part.getBoundingClientRect();

/** The lines of controls of a finished picture and the side that each goes to: by turns, or all to the right where they stand beside the picture. */
export const controlsOf = (screen: HTMLElement) => {
  const picture = screen.querySelector("canvas[role=img]");
  return [...screen.querySelectorAll<HTMLElement>("[data-controls] > *")].map((part, i) => {
    const beside = !!picture && rect(part).x >= rect(picture).right;
    return { part, side: !beside && i % 2 ? -1 : 1 };
  });
};

/** The way past the end of `box`, which cuts the part off, on that side. */
export function pastEnd(part: HTMLElement, box: HTMLElement, side: number): Keyframe {
  const [own, all] = [rect(part), rect(box)];
  const scale = all.width / box.offsetWidth || 1; // the video on /screens draws the page larger
  return { transform: `translateX(${(side < 0 ? all.x - own.right : all.right - own.x) / scale}px)` };
}

/** A picture shows as far as a slit across its middle is `open`, with the line around it. */
export const slit = (open: number) => `inset(calc(${((1 - open) * 50).toFixed(2)}% - ${open ? 2 : 0}px) -2px round 11px)`;
