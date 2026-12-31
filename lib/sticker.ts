import type { Size } from "./sprite-size";

/** The pixels within `width` of a solid one, in a picture with `width` more room on every side. From 2 up its corners come out stepped. */
export function grow(solid: (x: number, y: number) => boolean, size: Size, width: number): boolean[] {
  const wide = size.width + 2 * width;
  const reach = Array.from({ length: 2 * width + 1 }, (_, i) => i - width);
  const near = reach.flatMap((dx) => reach.map((dy) => [dx, dy])).filter(([dx, dy]) => dx * dx + dy * dy <= (width + 0.5) ** 2);
  return Array.from({ length: wide * (size.height + 2 * width) }, (_, i) =>
    near.some(([dx, dy]) => {
      const [x, y] = [(i % wide) - width + dx, Math.floor(i / wide) - width + dy];
      return x >= 0 && y >= 0 && x < size.width && y < size.height && solid(x, y);
    }),
  );
}

/** A picture, four values for each pixel, as on a canvas. */
export type Pixels = Size & { data: Uint8ClampedArray<ArrayBuffer> };

/** How much larger than its own grid a saved sticker is. */
export const SAVED = 10;
const SHADOW = { by: 2, color: [11, 15, 36, 115] };
/** How dark the shadow is, from 0 to 1. */
export const SHADE = SHADOW.color[3] / 255;

/**
 * The sprite as a sticker, on a grid of its own pixels: a white stroke this many pixels wide, and a hard shadow two pixels
 * to the right and down. The preview and every file come from this one picture, so they match.
 */
export function sticker(sprite: Pixels, stroke: number, shadow: boolean): Pixels {
  const [first, ...more] = Object.values(pieces(sprite, stroke, shadow));
  for (const piece of more) lay(first, { pixels: piece, x: 0, y: 0, times: 1 });
  return first;
}

/** What a sticker is made of, from the back to the front, each as large as the sticker. Two stickers laid piece by piece get one outline and one shadow around both. */
export function pieces(sprite: Pixels, stroke: number, shadow: boolean): Record<"shade" | "edge" | "figure", Pixels> {
  const room = stroke + (shadow ? SHADOW.by : 0); // on every side, so that nothing is cut off
  const [width, height] = [sprite.width + 2 * room, sprite.height + 2 * room];
  const solid = (x: number, y: number) => sprite.data[(y * sprite.width + x) * 4 + 3] > 127;
  const shape = grow(solid, sprite, stroke);
  const wide = sprite.width + 2 * stroke;
  const paint = (right: number, color: (x: number, y: number) => ArrayLike<number> | undefined) => {
    const data = new Uint8ClampedArray(width * height * 4);
    shape.forEach((on, i) => {
      const [x, y] = [i % wide, Math.floor(i / wide)];
      const found = on && color(x - stroke, y - stroke);
      if (found) data.set(found, ((y + room - stroke + right) * width + x + room - stroke + right) * 4);
    });
    return { width, height, data };
  };
  return {
    shade: paint(SHADOW.by, () => (shadow ? SHADOW.color : undefined)),
    edge: paint(0, () => (stroke ? [255, 255, 255, 255] : undefined)),
    figure: paint(0, (x, y) => {
      if (Math.min(x, y) < 0 || x >= sprite.width || y >= sprite.height || !solid(x, y)) return;
      const at = (y * sprite.width + x) * 4;
      return [...sprite.data.subarray(at, at + 3), 255];
    }),
  };
}

/** The other way round, from left to right. */
export function mirror({ width, height, data }: Pixels): Pixels {
  const from = new Uint32Array(data.slice().buffer);
  const to = Uint32Array.from(from, (_, i) => from[i - (i % width) + width - 1 - (i % width)]);
  return { width, height, data: new Uint8ClampedArray(to.buffer) };
}

/** Pixels in a drawing: where their upper left corner is and how large one of them is. */
export type Layer = { pixels: Pixels; x: number; y: number; times: number };

/**
 * Lays a layer over a picture that is `across` and `down` times as large as the one the layer was placed on. Each of its pixels
 * becomes a block of one flat color, whose edges are whole pixels, so none blends with its neighbor at any size.
 */
export function lay(onto: Pixels, { pixels, x, y, times }: Layer, across = 1, down = across) {
  const columns = blocks(pixels.width, x, times, across, onto.width);
  const [from, to] = [new Uint32Array(pixels.data.buffer), new Uint32Array(onto.data.buffer)];
  blocks(pixels.height, y, times, down, onto.height).forEach((row, high) =>
    columns.forEach((column, wide) => {
      const [source, target] = [row * pixels.width + column, high * onto.width + wide];
      const part = pixels.data[source * 4 + 3] / 255;
      if (!part) return;
      if (part === 1 || !onto.data[target * 4 + 3]) to[target] = from[source];
      else for (let i = 0; i < 3; i++) onto.data[target * 4 + i] = pixels.data[source * 4 + i] * part + onto.data[target * 4 + i] * (1 - part);
    }),
  );
}

/** Where a layer's pixel starts, as a whole pixel of the file. The PNG and the vector both ask here, so that they round alike. */
const edge = (start: number, i: number, times: number, scale = 1) => Math.round((start + i * times) * scale);

/** For each place along one side of the picture, which of the layer's pixels covers it. Empty where none does. */
function blocks(count: number, start: number, times: number, scale: number, length: number): number[] {
  const found: number[] = [];
  for (let i = 0; i < count; i++) for (let at = Math.max(0, edge(start, i, times, scale)); at < Math.min(length, edge(start, i + 1, times, scale)); at++) found[at] = i;
  return found;
}

/** The same without its transparency. Shadows are laid like this and made transparent together, so that where they meet they are no darker. */
export const opaque = (pixels: Pixels): Pixels => ({ ...pixels, data: pixels.data.map((value, i) => (i % 4 === 3 && value ? 255 : value)) });

/** A picture of this size as a drawing of rectangles, one for each run of equal pixels in a row of a layer, with the same edges as in the PNG, because each viewer rounds a broken one in its own way. It has no size of its own. Layers in a list are shadows, and where they meet they are no darker. */
export function vector({ width, height }: Size, layers: (Layer | Layer[])[], color?: string): string {
  const back = color ? `<rect width="${width}" height="${height}" fill="${color}"/>` : "";
  const group = (layer: Layer) => `<g>${rects(layer)}</g>`;
  const groups = layers.map((one) => (Array.isArray(one) ? `<g opacity="${SHADE.toFixed(3)}">${one.map((shade) => group({ ...shade, pixels: opaque(shade.pixels) })).join("")}</g>` : group(one)));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges">${back}${groups.join("")}</svg>`;
}

function rects({ pixels: { width, data }, x, y, times }: Layer): string {
  const pixels = new Uint32Array(data.buffer);
  const rects: string[] = [];
  for (let start = 0; start < pixels.length; ) {
    let end = start + 1;
    while (end % width && pixels[end] === pixels[start]) end++;
    const [r, g, b, a] = data.subarray(start * 4, start * 4 + 4);
    const [column, row] = [start % width, Math.floor(start / width)];
    const [left, top] = [edge(x, column, times), edge(y, row, times)];
    if (a) rects.push(`<rect x="${left}" y="${top}" width="${edge(x, column + end - start, times) - left}" height="${edge(y, row + 1, times) - top}" fill="rgb(${r},${g},${b})"${a < 255 ? ` fill-opacity="${(a / 255).toFixed(3)}"` : ""}/>`);
    start = end;
  }
  return rects.join("");
}
