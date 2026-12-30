import { photoBox, type PhotoPlace, spriteBox, type SpritePlace } from "@/lib/scene";
import type { Size } from "@/lib/sprite-size";
import { type Layer, mirror, type Pixels, vector } from "@/lib/sticker";
import { load } from "../lineup/figure";
import { paint } from "./paint";

/** What lies behind the sprite. Without any of them the picture is clear there. */
export type Behind = { photo: HTMLCanvasElement; place: PhotoPlace } | { pixels: Pixels; unit: number } | { color: string } | undefined;
export type Picture = { size: Size; behind: Behind; /** Whether what is behind is the other way round. */ turned: boolean; sticker?: Pixels; place: SpritePlace };

/** The sticker's figure, without the clear part around it. */
function cut({ sticker, place, size }: Picture): Layer | undefined {
  if (!sticker) return;
  const figure = bounds(sticker);
  const { x, y } = spriteBox(place, figure, size);
  return { pixels: sticker, x: x - figure.x * place.times, y: y - figure.y * place.times, times: place.times };
}

/** Draws the picture, on the page and for the file alike. */
export function drawPicture(canvas: HTMLCanvasElement, picture: Picture) {
  const { size, behind, turned } = picture;
  if (canvas.width !== size.width || canvas.height !== size.height) Object.assign(canvas, size);
  const context = canvas.getContext("2d")!;
  context.clearRect(0, 0, size.width, size.height);
  context.save();
  if (turned) context.setTransform(-1, 0, 0, 1, size.width, 0);
  if (behind && "photo" in behind) {
    const box = photoBox(behind.place, behind.photo, size);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(behind.photo, box.x, box.y, box.width, box.height);
  } else if (behind && "color" in behind) {
    context.fillStyle = behind.color;
    context.fillRect(0, 0, size.width, size.height);
  } else if (behind) {
    const { pixels, unit } = behind;
    context.imageSmoothingEnabled = false;
    context.drawImage(paint(document.createElement("canvas"), pixels), 0, 0, pixels.width * unit, pixels.height * unit);
  }
  context.restore();
  const sprite = cut(picture);
  if (!sprite) return;
  const { pixels, x, y, times } = sprite;
  context.imageSmoothingEnabled = false;
  context.drawImage(paint(document.createElement("canvas"), pixels), x, y, pixels.width * times, pixels.height * times);
}

/** The same picture as a drawing. A photo can't be one. */
export function vectorPicture(picture: Picture): string | undefined {
  const { size, behind, turned } = picture;
  if (behind && "photo" in behind) return;
  const scenery = behind && "pixels" in behind ? [{ pixels: turned ? mirror(behind.pixels) : behind.pixels, x: turned ? size.width - behind.pixels.width * behind.unit : 0, y: 0, times: behind.unit }] : [];
  const sprite = cut(picture);
  return vector(size, sprite ? [...scenery, sprite] : scenery, behind && "color" in behind ? behind.color : undefined);
}

/** The longest side of any picture, so a photo this wide and high has the pixels for each shape. */
const ENOUGH = 1600;
/** A photo as a canvas, no larger than the picture can use, so that moving it stays smooth. */
export async function readPhoto(url: string): Promise<HTMLCanvasElement | undefined> {
  const picture = await load(url);
  if (!picture?.naturalWidth) return;
  const times = Math.min(1, ENOUGH / Math.min(picture.naturalWidth, picture.naturalHeight));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(picture.naturalWidth * times), height: Math.round(picture.naturalHeight * times) });
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const found = new WeakMap<Pixels, Size & { x: number; y: number }>();
/** The part of the sticker that isn't clear. A person takes about half of their canvas. */
export function bounds(sticker: Pixels) {
  const known = found.get(sticker);
  if (known) return known;
  let [left, top, right, bottom] = [sticker.width, sticker.height, 0, 0];
  for (let i = 0; i < sticker.width * sticker.height; i++) {
    if (!sticker.data[i * 4 + 3]) continue;
    const [x, y] = [i % sticker.width, Math.floor(i / sticker.width)];
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
  }
  const box = { x: left, y: top, width: right - left, height: bottom - top };
  found.set(sticker, box);
  return box;
}
