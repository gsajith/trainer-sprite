import type { Box } from "@/lib/scene";
import { LOOK } from "@/lib/look";
import styles from "./machine.module.css";
import { corner, type Picture } from "./picture";
import { paint } from "./paint";

/** A sprite between its tile in the box and its place on the finished picture. `open` is how much of the scene behind that place shows, from 0 to 1. */
type Flight = { /** Its own page. */ path: string; image: HTMLCanvasElement; at: Box; open: number };
let flight: Flight | undefined;
/** The sprite that is on its way now, and where. The next way takes it on from there. */
export const inFlight = () => flight;

const mix = (from: number, to: number, at: number) => from + (to - from) * at;
export const between = (a: Box, b: Box, at: number): Box => ({ x: mix(a.x, b.x, at), y: mix(a.y, b.y, at), width: mix(a.width, b.width, at), height: mix(a.height, b.height, at) });

/** The sprite on a finished picture that lies at `frame`, with its outline and shadow. */
export const onPicture = (picture: Picture, frame: Box) => ({ image: paint(document.createElement("canvas"), spriteOn(picture).whole), at: placeOn(picture, frame) });
const spriteOn = ({ stickers }: Picture) => stickers.find(({ key }) => !key) ?? stickers[0]; // the others are buddies
export function placeOn(picture: Picture, frame: Box): Box {
  const { whole } = spriteOn(picture);
  const { x, y, times } = corner(spriteOn(picture), picture.size);
  const scale = frame.width / picture.size.width;
  return { x: frame.x + x * scale, y: frame.y + y * scale, width: whole.width * times * scale, height: whole.height * times * scale };
}

/** The same image where it covers the sprite in its tile, which has the same outline. `columns` is how many of its own pixels that is wide. */
export function onTile(image: HTMLCanvasElement, tile: Box, columns: number): Box {
  const one = tile.width / columns;
  const [width, height] = [image.width * one, image.height * one];
  return { x: tile.x - (width - tile.width) / 2, y: tile.y - (height - tile.height) / 2, width, height };
}

type Way = {
  /** The sprite's own page. */
  path: string;
  image: HTMLCanvasElement;
  from: Box;
  /** Asked in each frame, because the machine is on its way too. */
  to: () => Box;
  /** How long the way takes, in milliseconds. */
  time: number;
  /** How far it is, from 0 to 1. */
  clock: () => number;
  /** How much of the scene shows then. */
  open: (at: number) => number;
  /** The box's row, which cuts off a tile at its end, and whether the way starts there or ends there. */
  row?: Box;
  back: boolean;
};

const smooth = (at: number) => at * at * (3 - 2 * at);

/** Draws the sprite over the whole page on its way, until what this returns is called. */
export function fly({ path, image, from, to, time, clock, open, row, back }: Way): () => void {
  const canvas = document.createElement("canvas");
  canvas.className = styles.entrance;
  canvas.ariaHidden = "true";
  canvas.dataset.travels = "";
  document.body.append(canvas);
  let next = 0;
  const go = () => {
    const at = Math.min(clock(), 1);
    const way = smooth(at);
    const box = between(from, to(), way);
    box.y -= LOOK.lift * 4 * way * (1 - way);
    flight = { path, image, at: box, open: open(at) };
    canvas.dataset.travels = [box.x, box.y, box.width, box.height, at * time].map((one) => one.toFixed(1)).join(" "); // for scripts/ways.ts, which sees no canvas
    const dots = devicePixelRatio;
    const [width, height] = [Math.round(canvas.offsetWidth * dots), Math.round(canvas.offsetHeight * dots)];
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const context = canvas.getContext("2d")!;
    context.resetTransform();
    context.clearRect(0, 0, width, height);
    context.scale(dots, dots);
    context.imageSmoothingEnabled = false;
    context.save();
    if (row) {
      // It comes out from behind the row's end soon after it starts, and goes there again just before it lands.
      const out = Math.min((back ? 1 - way : way) * 6, 1);
      const [left, right] = [mix(row.x, Math.min(row.x, box.x), out), mix(row.x + row.width, Math.max(row.x + row.width, box.x + box.width), out)];
      context.beginPath();
      context.rect(left, 0, right - left, canvas.offsetHeight);
      context.clip();
    }
    context.drawImage(image, box.x, box.y, box.width, box.height);
    context.restore();
    next = requestAnimationFrame(go);
  };
  go();
  return () => {
    cancelAnimationFrame(next);
    canvas.remove();
    flight = undefined;
  };
}
