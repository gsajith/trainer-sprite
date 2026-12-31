import { LOOK } from "@/lib/look";
import type { Box } from "@/lib/scene";
import { BACK, FLIPS_IN } from "./flip";
import { slit } from "./parts";
import { boxIn, settle, shift, softly } from "./reshape";
import { emerge } from "./sign";

/** The finished picture as it stood, in the machine's pixels. */
export type Left = { canvas: HTMLCanvasElement; box: Box; screenTop: number };

const px = (value: number) => `${value}px`;
const at = ({ x, y, width, height }: Box) => ({ left: px(x), top: px(y), width: px(width), height: px(height) });

/**
 * After "New photo": the finished picture becomes the small photo of the home screen, in the same time and pace as the machine closes round it.
 * It is measured before anything moves, and only the photo's spot moves: the photo on it goes from its crop on the picture to the spot's own, and the picture with the sprite closes over it to a slit.
 */
export function comeBack(machine: HTMLElement, screen: HTMLElement, left: Left): ((how: KeyframeAnimationOptions) => void) | undefined {
  const spot = screen.querySelector<HTMLElement>("[data-part]");
  const old = spot?.querySelector<HTMLElement>("[data-old]");
  if (!spot || !old) return;
  const end = boxIn(spot, machine);
  const sign = machine.firstElementChild as HTMLElement;
  const room = parseFloat(getComputedStyle(sign).marginBottom);
  const higher = left.screenTop - boxIn(screen, machine).y; // a phone's finished screen has no sign, so it stands higher
  const tiles = [...screen.querySelectorAll<HTMLElement>("[data-example]")].map((tile) => {
    // When the picture has shrunk past its left edge, in parts of the time.
    const right = left.box.x + left.box.width;
    const need = (right - boxIn(tile, machine).x) / (right - end.x - end.width);
    return { tile, high: px(tile.offsetHeight), free: softly(Math.min(Math.max(need, 0), 1)) };
  });
  const { canvas, box: start } = left;
  const image = old.querySelector("img")!;
  const [across, down] = getComputedStyle(image).objectPosition.split(" ").map((part) => parseFloat(part) / 100);
  const cover = (wide: number, high: number): Box => {
    const times = Math.max(end.width / wide, end.height / high);
    return { x: (end.width - wide * times) * across, y: (end.height - high * times) * down, width: wide * times, height: high * times };
  };
  // Where the photo lies on the picture, in parts of it. Another scene has none.
  const [x, y, width, height] = (canvas.dataset.photoAt ?? "").split(" ").map(Number);
  const photo = width ? { from: { x: x * start.width, y: y * start.height, width: width * start.width, height: height * start.height }, to: cover(width * start.width, height * start.height) } : undefined;
  const whole = photo ? { x: photo.to.x - (x * photo.to.width) / width, y: photo.to.y - (y * photo.to.height) / height, width: photo.to.width / width, height: photo.to.height / height } : cover(start.width, start.height);

  return (how) => {
    shift(spot, start.x - end.x, start.y - end.y - higher, how);
    settle(spot, { width: [px(start.width), px(end.width)], height: [px(start.height), px(end.height)], zIndex: [5, 5] }, how);
    // The sign comes out of the screen as fast as its room opens.
    if (higher < 0) {
      settle(sign, { marginBottom: [px(room + higher), px(room)] }, how);
      emerge(sign, -higher, Number(how.duration));
    }
    // Each flips in as soon as its spot is free, and doesn't stretch with the screen.
    tiles.forEach(({ tile, high, free }) => {
      settle(tile, { height: [high, high] }, how);
      settle(tile, FLIPS_IN, { duration: (LOOK.flip * LOOK.back) / 100, delay: Number(how.duration) * free, easing: BACK });
    });
    old.querySelector("svg")!.animate({ opacity: [0.45, 1] }, how); // the picture's own line is as faint

    const over = document.createElement("span");
    over.style.cssText = "position:absolute;inset:1px;overflow:hidden;border-radius:12px;pointer-events:none";
    over.ariaHidden = "true";
    const inner = document.createElement("span");
    inner.style.cssText = "position:absolute;inset:-1px";
    over.append(inner);
    if (photo) {
      const copy = new Image();
      copy.src = image.src;
      copy.alt = "";
      copy.style.cssText = "position:absolute;max-width:none";
      inner.append(copy);
      copy.animate([at(photo.from), at(photo.to)], { ...how, fill: "forwards" });
    }
    canvas.removeAttribute("class");
    canvas.removeAttribute("tabindex");
    canvas.removeAttribute("role");
    canvas.style.cssText = "position:absolute;max-width:none";
    inner.append(canvas);
    canvas.animate([at({ x: 0, y: 0, width: start.width, height: start.height }), at(whole)], { ...how, fill: "forwards" });
    canvas.animate([{ clipPath: slit(1) }, { clipPath: slit(0), offset: 0.7 }, { clipPath: slit(0) }], { ...how, easing: "linear", fill: "forwards" });
    image.after(over);

    // The home screen's keys are taller than the finished one's: they come up from inside the machine, not from under it.
    machine.dataset.clips = "";
    const done = () => {
      over.remove();
      delete machine.dataset.clips;
    };
    machine.animate({}, how).finished.then(done, done);
  };
}
