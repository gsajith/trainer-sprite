import { decode, encode } from "@/lib/png";
import { photoBox, type PhotoPlace, spriteBox, type SpritePlace } from "@/lib/scene";
import type { Size } from "@/lib/sprite-size";
import { lay, type Layer, mirror, type Pixels, vector } from "@/lib/sticker";
import { load } from "../lineup/figure";
import { paint } from "./paint";

/** What lies behind the sprite. Without any of them the picture is clear there. */
export type Behind = { photo: HTMLCanvasElement; place: PhotoPlace } | { pixels: Pixels; unit: number } | { color: string } | undefined;
/** Everything on it is placed as on a picture of this size. What is drawn from it can be smaller. */
export type Picture = { size: Size; behind: Behind; /** Whether what is behind is the other way round. */ turned: boolean; sticker?: Pixels; place: SpritePlace };

/** The sticker's figure, without the clear part around it. */
function cut({ sticker, place, size }: Picture): Layer | undefined {
  if (!sticker) return;
  const figure = bounds(sticker);
  const { x, y } = spriteBox(place, figure, size);
  return { pixels: sticker, x: x - figure.x * place.times, y: y - figure.y * place.times, times: place.times };
}

/** What is made of large pixels, from the back to the front. */
function layers(picture: Picture): Layer[] {
  const { size, behind, turned } = picture;
  const sprite = cut(picture);
  const scenery = behind && "pixels" in behind ? [{ pixels: turned ? mirror(behind.pixels) : behind.pixels, x: turned ? size.width - behind.pixels.width * behind.unit : 0, y: 0, times: behind.unit }] : [];
  return sprite ? [...scenery, sprite] : scenery;
}

/** A clear picture, or one of a color like #a1b2c3. */
export function plain({ width, height }: Size, color = "#00000000"): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  const [red, green, blue, alpha = 255] = color.match(/\w\w/g)!.map((part) => parseInt(part, 16));
  new Uint32Array(data.buffer).fill(new Uint32Array(Uint8Array.of(red, green, blue, alpha).buffer)[0]);
  return { width, height, data };
}

/** The large pixels, laid on `onto` or on the plain color. */
function laid(picture: Picture, shown: Size, onto = plain(shown, picture.behind && "color" in picture.behind ? picture.behind.color : undefined)) {
  for (const layer of layers(picture)) lay(onto, layer, shown.width / picture.size.width, shown.height / picture.size.height);
  return onto;
}

/** Clears the canvas and draws the photo on it, if there is one behind the sprite. */
function drawPhoto(canvas: HTMLCanvasElement, { size, behind, turned }: Picture, shown: Size) {
  Object.assign(canvas, { width: shown.width, height: shown.height });
  const context = canvas.getContext("2d")!;
  if (!behind || !("photo" in behind)) return context;
  context.scale(shown.width / size.width, shown.height / size.height);
  if (turned) context.transform(-1, 0, 0, 1, size.width, 0);
  const box = photoBox(behind.place, behind.photo, size);
  context.imageSmoothingQuality = "high";
  context.drawImage(behind.photo, box.x, box.y, box.width, box.height);
  context.resetTransform();
  return context;
}

/** Draws the picture on the page, in as many pixels as the window has for it, so that the browser doesn't scale it again. */
export function drawPicture(canvas: HTMLCanvasElement, picture: Picture, shown: Size) {
  drawPhoto(canvas, picture, shown).drawImage(paint(document.createElement("canvas"), laid(picture, shown)), 0, 0);
}

/** The picture as a PNG file of this size. Only a photo comes from a canvas (lib/png.ts says why). */
export function pngPicture(picture: Picture, size: Size) {
  const photo = picture.behind && "photo" in picture.behind ? (drawPhoto(document.createElement("canvas"), picture, size).getImageData(0, 0, size.width, size.height) as Pixels) : undefined;
  return encode(laid(picture, size, photo));
}

/** The same picture as a drawing. A photo can't be one. */
export function vectorPicture(picture: Picture): string | undefined {
  const { size, behind } = picture;
  if (behind && "photo" in behind) return;
  return vector(size, layers(picture), behind && "color" in behind ? behind.color : undefined);
}

/** The pixels of one of the site's own PNG files, or of a sprite. */
export const readPixels = async (url: string): Promise<Pixels | undefined> =>
  fetch(url)
    .then(async (answer) => decode(new Uint8Array(await answer.arrayBuffer())))
    .catch(() => undefined);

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
