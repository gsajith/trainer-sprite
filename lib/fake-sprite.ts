// Made-up sprites, drawn in code at no cost: what the fake generator answers with, and the group sprites on /screens.
import sharp from "sharp";
import type { Box } from "./jev";
import type { Size } from "./sprite-size";

/** One person's canvas, the largest of each shape for a group (issue #166), two larger ones for many people (issue #203), and two that are taller than wide (issue #229). */
export const CANVASES = {
  person: { width: 80, height: 80 },
  square: { width: 96, height: 96 },
  wide: { width: 144, height: 96 },
  tall: { width: 96, height: 136 },
  "large-wide": { width: 256, height: 128 },
  "large-square": { width: 192, height: 192 },
  "large-tall": { width: 128, height: 192 },
  "large-upright": { width: 160, height: 192 },
} satisfies Record<string, Size>;
export type Shape = keyof typeof CANVASES;

const SCALED = 1024;

type Part = [color: string, x: number, y: number, width: number, height: number];
/** Hair, skin, shirt, trousers and shoes. */
type Colors = [string, string, string, string, string];
const BLUE: Colors = ["#3b2a20", "#c98f68", "#2f5d8a", "#33363d", "#7a2e2e"];
const GREEN: Colors = ["#1f1a17", "#8a5a3c", "#4f7f4a", "#5b4a3a", "#26262b"];
const RED: Colors = ["#a8612c", "#e6b594", "#b5443c", "#2c3a5c", "#e0e0dc"];
const YELLOW: Colors = ["#d9b25f", "#f0c7a6", "#d99a2b", "#4c5a78", "#6a3f7a"];

/** 34 wide. The legs take what is left of the height. */
const adult = (x: number, y: number, height: number, [hair, skin, shirt, trousers, shoes]: Colors): Part[] => [
  [hair, x + 7, y, 20, 9], [skin, x + 8, y + 9, 18, 10], [shirt, x + 5, y + 19, 24, 27], [skin, x, y + 20, 5, 24], [skin, x + 29, y + 20, 5, 24],
  [trousers, x + 7, y + 46, 8, height - 52], [trousers, x + 19, y + 46, 8, height - 52], [shoes, x + 5, y + height - 6, 10, 6], [shoes, x + 19, y + height - 6, 10, 6],
];
/** 22 wide and 44 high. */
const child = (x: number, y: number, [hair, skin, shirt, trousers, shoes]: Colors): Part[] => [
  [hair, x + 5, y, 12, 6], [skin, x + 5, y + 6, 12, 8], [shirt, x + 4, y + 14, 14, 14], [skin, x, y + 15, 4, 12], [skin, x + 18, y + 15, 4, 12],
  [trousers, x + 5, y + 28, 5, 12], [trousers, x + 12, y + 28, 5, 12], [shoes, x + 4, y + 40, 6, 4], [shoes, x + 12, y + 40, 6, 4],
];

const COLORS = [BLUE, GREEN, RED, YELLOW];
/** Adults beside each other, all as tall as `height` says, from the left border on. */
const row = (count: number, apart: number, x: number, y: number, height: number) => Array.from({ length: count }, (_, i) => adult(x + i * apart, y, height, COLORS[(i + y) % 4])).flat();

/** A group reaches all four borders of its canvas, so that a picture that cuts something off shows it. */
const PEOPLE: Record<Shape, Part[]> = {
  person: adult(23, 2, 76, BLUE),
  square: [...child(0, 52, RED), ...adult(31, 0, 96, BLUE), ...child(74, 52, YELLOW)],
  wide: [...adult(0, 0, 96, BLUE), ...adult(37, 6, 90, GREEN), ...adult(73, 12, 84, RED), ...adult(110, 3, 93, YELLOW)],
  tall: [...child(0, 92, RED), ...adult(31, 44, 92, BLUE), ...child(37, 0, GREEN), ...child(74, 92, YELLOW)],
  "large-wide": [...row(7, 37, 0, 0, 128), ...[19, 56, 93, 130, 167, 204].flatMap((x, i) => child(x, 84, COLORS[(i + 2) % 4]))],
  "large-square": [...row(4, 40, 38, 0, 100), ...row(4, 52, 0, 92, 100), ...[29, 81, 133].flatMap((x, i) => child(x, 148, COLORS[(i + 1) % 4]))],
  "large-tall": [...row(3, 47, 0, 0, 100), ...row(2, 47, 23, 92, 100), ...[0, 106].flatMap((x, i) => child(x, 148, COLORS[(i + 1) % 4]))],
  "large-upright": [...row(4, 42, 0, 0, 100), ...row(3, 42, 21, 92, 100), ...[0, 138].flatMap((x, i) => child(x, 148, COLORS[(i + 2) % 4]))],
};

const drawn = (parts: Part[], round = 0) => parts.map(([fill, x, y, width, height]) => `<rect fill="${fill}" x="${x}" y="${y}" width="${width}" height="${height}" rx="${round}"/>`).join("");

/** A stand-in for the photo a group's sprite is made from: the same people outdoors, with room around them. Upright for a tall group, 3 by 2 for the others, and wider where they need it. */
export async function fakePhoto(shape: Shape): Promise<Buffer> {
  const { width, height } = CANVASES[shape];
  const high = height + 34;
  const wide = Math.round(shape === "tall" ? (high * 3) / 4 : Math.max((high * 3) / 2, width + 34));
  const back = `<rect width="${wide}" height="${high}" fill="#b9d3dc"/><circle cx="${wide * 0.8}" cy="${high * 0.55}" r="${high * 0.3}" fill="#7f9f83"/><circle cx="${wide * 0.12}" cy="${high * 0.6}" r="${high * 0.26}" fill="#8fae8c"/><rect y="${high * 0.68}" width="${wide}" height="${high}" fill="#c9b48c"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wide * 4}" height="${high * 4}" viewBox="0 0 ${wide} ${high}">${back}<g transform="translate(${(wide - width) / 2} 22)">${drawn(PEOPLE[shape], 2.5)}</g></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

/** An upright photo with four people low in it, and where the first of them is. */
export async function fakeLowPhoto(): Promise<{ photo: Buffer; person: Box }> {
  const [wide, high, left, top] = [180, 240, 18, 128];
  const back = `<rect width="${wide}" height="${high}" fill="#b9d3dc"/><rect y="150" width="${wide}" height="${high}" fill="#c9b48c"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wide * 4}" height="${high * 4}" viewBox="0 0 ${wide} ${high}">${back}<g transform="translate(${left} ${top})">${drawn(PEOPLE.wide, 2.5)}</g></svg>`;
  const person = { top: top / high, bottom: (top + 96) / high, left: left / wide, right: (left + 34) / wide };
  return { photo: await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer(), person };
}

/** The sprite, and its large copy as the finish step makes it: whole square pixels in the middle of 1024. */
export async function fakeSprite(shape: Shape): Promise<{ sprite: Buffer; scaled: Buffer }> {
  const { width, height } = CANVASES[shape];
  const sprite = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" shape-rendering="crispEdges">${drawn(PEOPLE[shape])}</svg>`)).png().toBuffer();
  const times = Math.floor(SCALED / Math.max(width, height));
  const [left, top] = [(SCALED - width * times) / 2, (SCALED - height * times) / 2];
  const scaled = await sharp(sprite)
    .resize(width * times, height * times, { kernel: "nearest" })
    .extend({ left, right: left, top, bottom: top, background: "transparent" })
    .png()
    .toBuffer();
  return { sprite, scaled };
}
