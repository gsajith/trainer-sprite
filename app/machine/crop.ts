import type { Box } from "@/lib/jev";
import type { Size } from "@/lib/sprite-size";

/** Room above a head, as a part of the spot's height. */
const ABOVE = 0.05;

/**
 * The `object-position` that shows the box in a spot the photo covers. The box's center always shows, and the photo always
 * fills the spot. Somebody taller than the spot shows from the head down, as far as their center allows. Empty without a box, so the styles decide.
 */
export function cropPosition(box: Box | undefined, photo: Size, spot: Size): string {
  if (!box || !photo.width || !spot.width) return "";
  const scale = Math.max(spot.width / photo.width, spot.height / photo.height);
  const [wide, high] = [spot.width / (photo.width * scale), spot.height / (photo.height * scale)]; // the part of the photo that shows
  const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
  const top = Math.max(Math.min(y - high / 2, box.top - ABOVE * high), y - high);
  return `${percent(x - wide / 2, wide)} ${percent(top, high)}`;
}

/** Where the shown part starts, as CSS counts it: 0% at the photo's start, 100% at its end. */
function percent(start: number, shown: number): string {
  const free = 1 - shown;
  if (free < 0.0001) return "50%";
  return `${Math.round((Math.min(Math.max(start, 0), free) / free) * 10_000) / 100}%`;
}
