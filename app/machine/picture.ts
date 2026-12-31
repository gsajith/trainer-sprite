import { decode, encode, whole } from "@/lib/png";
import { PALETTES } from "@/lib/palette";
import { type Box, photoBox, type PhotoPlace, spriteBox, type SpritePlace } from "@/lib/scene";
import type { Size } from "@/lib/sprite-size";
import { lay, type Layer, opaque, type pieces, type Pixels, SHADE, vector } from "@/lib/sticker";
import { load } from "../lineup/figure";

/** What lies behind the sprite. Without any of them the picture is clear there. */
export type Behind = { photo: HTMLCanvasElement; place: PhotoPlace; /** The other way round, from left to right. */ turned?: boolean } | { pixels: Pixels; unit: number; view?: View } | { color: string } | undefined;
/** Which part of a meadow the pixels are, for the page alone. */
export type View = { name: string; whole: Pixels; x: number; y: number; turned?: boolean };
/** A sticker on the picture, in one piece and in its pieces. */
export type Placed = { /** Tells it from the others, while they come and go on the page. */ key?: number; whole: Pixels; pieces: ReturnType<typeof pieces>; place: SpritePlace; /** How wide it is of its own width, while it turns round on the page. */ narrow?: number };
/** Everything on it is placed as on a picture of this size. What is drawn from it can be smaller. */
export type Picture = { size: Size; behind: Behind; /** From the back to the front. */ stickers: Placed[] };

type Turning = Layer & { middle?: number; narrow?: number };

/** What is made of large pixels, from the back to the front, with a single sticker in one piece unless they are to be `apart`. Layers in a list are shadows, which are laid as one. */
function layers({ size, behind, stickers }: Picture, apart = stickers.length > 1): (Turning | Turning[])[] {
  const scenery = behind && "pixels" in behind ? [{ pixels: behind.pixels, x: 0, y: 0, times: behind.unit }] : [];
  const all = stickers.map((one) => {
    const { whole, pieces } = one;
    const at = { ...corner(one, size), middle: one.place.x * size.width, narrow: one.narrow };
    return { whole: { pixels: whole, ...at }, shade: { pixels: pieces.shade, ...at }, edge: { pixels: pieces.edge, ...at }, figure: { pixels: pieces.figure, ...at } };
  });
  if (!apart) return [...scenery, ...all.map((one) => one.whole)];
  // Both outlines lie under both figures, so where two stickers meet, one line goes around them.
  return [...scenery, all.map((one) => one.shade), ...all.map((one) => one.edge), ...all.map((one) => one.figure)];
}

/** Where a sticker's left upper corner lies on a picture of this size, with the clear part around the figure. The figure starts on a whole pixel. */
export function corner({ pieces, place }: Placed, size: Size) {
  const figure = body({ pieces });
  const { x, y } = spriteBox(place, figure, size);
  return { x: Math.round(x) - figure.x * place.times, y: Math.round(y) - figure.y * place.times, times: place.times };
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
  const [across, down] = [shown.width / picture.size.width, shown.height / picture.size.height];
  for (const layer of layers(picture)) {
    if (!Array.isArray(layer)) lay(onto, layer, across, down);
    else {
      const shades = plain(shown);
      for (const shade of layer) lay(shades, shade, across, down);
      lay(onto, { pixels: shades, x: 0, y: 0, times: 1 });
    }
  }
  return onto;
}

/** Clears the canvas and draws the photo on it, if there is one behind the sprite. */
function drawPhoto(canvas: HTMLCanvasElement, { size, behind }: Picture, shown: Size) {
  Object.assign(canvas, { width: shown.width, height: shown.height });
  const context = canvas.getContext("2d")!;
  if (!behind || !("photo" in behind)) return context;
  context.scale(shown.width / size.width, shown.height / size.height);
  if (behind.turned) context.transform(-1, 0, 0, 1, size.width, 0);
  const box = photoBox(behind.place, behind.photo, size);
  context.imageSmoothingQuality = "high";
  context.drawImage(behind.photo, box.x, box.y, box.width, box.height);
  context.resetTransform();
  return context;
}

const canvases = new WeakMap<Pixels, HTMLCanvasElement>();
/** The part of these pixels that isn't clear as a canvas, made once, which the browser draws many times faster than we lay them. */
export function drawn(pixels: Pixels, solid = false) {
  const known = canvases.get(pixels);
  if (known) return known;
  const { x, y, width, height } = bounds(pixels);
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d")!.putImageData(new ImageData((solid ? opaque(pixels) : pixels).data, pixels.width, pixels.height), -x, -y);
  canvases.set(pixels, canvas);
  return canvas;
}

const shownOn = new WeakMap<HTMLCanvasElement, Picture>();
/** What was last drawn on this canvas, for the sprite's way between two pages (travel.ts). */
export const pictureOn = (canvas: HTMLCanvasElement) => shownOn.get(canvas);

/** Draws the picture on the page, in as many pixels as the window has for it, so that the browser doesn't scale it again. The files are laid by us instead, because a canvas can change a color a little. `marked` is the sticker that gets corners around it, or what lies behind them, which gets a frame. No file has either. `out` is how far the corners still are from their place, from 1 to 0. */
export function drawPicture(canvas: HTMLCanvasElement, picture: Picture, shown: Size, marked?: Placed | "behind", out = 0) {
  shownOn.set(canvas, picture);
  const context = drawPhoto(canvas, picture, shown);
  if (picture.behind && "color" in picture.behind) {
    context.fillStyle = picture.behind.color;
    context.fillRect(0, 0, shown.width, shown.height);
  }
  const [across, down] = [shown.width / picture.size.width, shown.height / picture.size.height];
  const draw = (onto: CanvasRenderingContext2D, { pixels, x, y, times, middle = 0, narrow = 1 }: Turning, source = () => drawn(pixels)) => {
    const part = bounds(pixels); // alone, so that the room for a shadow changes nothing in how the browser scales it
    if (part.width <= 0) return;
    const [left, right] = [part.x, part.x + part.width].map((at) => Math.round((middle + (x + at * times - middle) * narrow) * across));
    const [top, bottom] = [part.y, part.y + part.height].map((at) => Math.round((y + at * times) * down));
    onto.imageSmoothingEnabled = times * Math.min(across, down) < 1; // else whole rows and columns of it would be missing
    onto.drawImage(source(), left, top, right - left, bottom - top);
  };
  for (const layer of layers(picture, true)) {
    if (!Array.isArray(layer)) draw(context, layer);
    else {
      const shades = Object.assign(document.createElement("canvas"), { width: shown.width, height: shown.height });
      for (const shade of layer) draw(shades.getContext("2d")!, shade, () => drawn(shade.pixels, true));
      context.globalAlpha = SHADE;
      context.drawImage(shades, 0, 0);
      context.globalAlpha = 1;
    }
  }
  if (marked === "behind") frame(context, shown);
  else if (marked) mark(context, spriteBox(marked.place, body(marked), picture.size), shown, shown.width / picture.size.width, out);
}

/** A line along the picture's edge, in the colors of the corners. */
function frame(context: CanvasRenderingContext2D, { width, height }: Size) {
  const line = Math.max(2, Math.round(width / 120));
  for (const [color, wide] of [[PALETTES.day.rim, 2 * line], [PALETTES.day.buy, line]] as const) {
    context.strokeStyle = color;
    context.lineWidth = wide;
    context.strokeRect(wide / 2, wide / 2, width - wide, height - wide);
  }
}

/** Four corners around a box, as far as it is on the picture, in the yellow of a chosen key with a dark edge. */
function mark(context: CanvasRenderingContext2D, box: Box, shown: Size, scale: number, out: number) {
  const full = Math.max(2, Math.round(shown.width / 120));
  const gap = full * 2 + Math.round(out * shown.width * 0.09);
  const line = Math.round(full * Math.min(1, 1.5 * (1 - out))); // they grow as they come
  if (!line) return;
  const long = line * 6;
  const [left, top] = [Math.max(line, Math.round(box.x * scale) - gap), Math.max(line, Math.round(box.y * scale) - gap)];
  const [right, bottom] = [Math.min(shown.width - line, Math.round((box.x + box.width) * scale) + gap), Math.min(shown.height - line, Math.round((box.y + box.height) * scale) + gap)];
  for (const [color, edge] of [[PALETTES.day.rim, line], [PALETTES.day.buy, 0]] as const) {
    context.fillStyle = color;
    for (const x of [left, right - line])
      for (const y of [top, bottom - line]) {
        context.fillRect((x === left ? left : right - long) - edge, y - edge, long + 2 * edge, line + 2 * edge);
        context.fillRect(x - edge, (y === top ? top : bottom - long) - edge, line + 2 * edge, long + 2 * edge);
      }
  }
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

/** The pixels of one of the site's own PNG files. */
export const readPixels = async (url: string): Promise<Pixels | undefined> =>
  fetch(url)
    .then(async (answer) => decode(new Uint8Array(await answer.arrayBuffer())))
    .catch(() => undefined);

/** The pixels of a creature, from the collection on another site. Its files are small, about 100 pixels wide, so one that is much larger or has nothing on it counts as not loaded, before it can hold up the page. */
export const readCreature = async (url: string): Promise<Pixels | undefined> =>
  fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10_000) })
    .then(async (answer) => decode(await whole(answer.body!, 200_000), 256))
    .then((pixels) => (pixels.data.some((value, i) => i % 4 === 3 && value > 127) ? pixels : undefined)) // what a sticker counts as solid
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

/** The part of a sticker that its place is the middle of: the figure itself, so that the outline and the shadow come and go around it. */
export const body = ({ pieces }: Pick<Placed, "pieces">) => bounds(pieces.figure);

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
