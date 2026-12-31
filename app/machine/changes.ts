import { type RefObject, useEffect, useRef, useState } from "react";
import { type Box, photoBox } from "@/lib/scene";
import type { Size } from "@/lib/sprite-size";
import { type Behind, drawn, drawPicture, type Picture, type Placed, type View } from "./picture";
import { isStill } from "./reshape";

/** How long each change on the picture takes, in milliseconds. */
const TIMES = { scene: 480, flip: 260, shape: 420, reset: 480 };
export type Change = keyof typeof TIMES;

const smooth = (at: number) => (at < 0.5 ? 4 * at ** 3 : 1 - (2 - 2 * at) ** 3 / 2);
/** Goes about a thirtieth of the picture too far, then settles. */
const bounce = (at: number) => 1 + 2 * (at - 1) ** 3 + (at - 1) ** 2;
const between = (from: number, to: number, at: number) => from + (to - from) * at;

/** The picture as it stands in the page: `box` is its size there. */
type Still = { picture: Picture; box: Size; /** Everything behind the sprite, as it was drawn. */ scene: HTMLCanvasElement; /** Where all of the photo or the meadow lay, if it was on its way. */ lies?: Box };
type Run = { what: Change; from: Still; /** The scenes push each other: 1 when the new one comes from the right. */ by?: number; /** The window's pixels for each of the page's. Measured before the change, because `shown` stays as it was until the end, and the frame doesn't. */ times: number; start: number };

/** A buddy that comes or leaves, in the time and with the bounce of the Reset key (output.module.css). */
type Pop = { key: number; /** The one that leaves, and how many it lay above. */ leaves?: { sticker: Placed; above: number }; start: number };
const POP = { wait: 100, in: 220, out: 150 };
const grow = (at: number) => 1 + 2.5 * (at - 1) ** 3 + 1.5 * (at - 1) ** 2;
const size = ({ leaves, start }: Pop) => {
  const passed = performance.now() - start;
  return leaves ? 1 - Math.min(1, Math.max(0, passed / POP.out)) ** 2 : grow(Math.min(1, Math.max(0, passed / POP.in)));
};
const isOver = ({ leaves, start }: Pop) => performance.now() - start >= (leaves ? POP.out : POP.in);

/** How long the corners take to close in around a sprite that has just landed. */
const CORNERS = 340;

type Props = {
  canvas: RefObject<HTMLCanvasElement | null>;
  picture?: Picture;
  selected?: Placed | "behind";
  shown?: Size;
  /** The canvas has another size, in the window's pixels. */
  onShown: (shown: Size) => void;
  /** Those with a key up to this one were there from the start. */
  quiet: number;
  /** The sprite is on its way here from the making (entrance.tsx), which hides the canvas until it lands. */
  arrives: boolean;
};

/**
 * Draws the picture. After `begin` it goes from how it stood to how it is now: scenes push each other out, a flipped figure or background turns round in its place, buddies pop in and out, and the frame
 * grows or shrinks to its new shape with everything on it going to its new place. Only on the page: the files are the finished picture's at once.
 */
export function useChanges({ canvas, picture, selected, shown, onShown, quiet, arrives }: Props) {
  const run = useRef<Run>(undefined);
  const now = useRef<Still>(undefined); // how it stands in the middle of a change, for one that begins there
  const pops = useRef<Pop[]>([]);
  const last = useRef<Placed[]>([]);
  const lands = useRef<{ start?: number } | undefined>(arrives ? {} : undefined); // until the corners are around the sprite
  const [count, setCount] = useState(0); // of the changes since it last stood still

  useEffect(() => {
    const frame = canvas.current!;
    if (!picture || !shown?.width) return;
    pops.current = listPops(pops.current, last.current, picture.stickers, quiet);
    last.current = picture.stickers;
    /** How far the corners still are from their place: all the way until the sprite has landed. */
    const cornersOut = () => {
      if (!lands.current || isStill()) return 0;
      if (frame.style.visibility !== "hidden") lands.current.start ??= performance.now();
      const { start } = lands.current;
      const at = start === undefined ? 0 : (performance.now() - start) / CORNERS;
      if (at < 1) return 1 - bounce(at);
      lands.current = undefined;
      return 0;
    };
    const draw = (onto: HTMLCanvasElement, picture: Picture, size: Size) => {
      const stickers = popped(picture.stickers, pops.current);
      const marked = selected && selected !== "behind" ? stickers.find(({ key }) => key === selected.key) : selected;
      const isTiny = marked && marked !== "behind" && marked.place.times < picture.stickers.find(({ key }) => key === marked.key)!.place.times / 4;
      drawPicture(onto, { ...picture, stickers }, size, isTiny ? undefined : marked, cornersOut()); // the four corners would be one blob
    };
    const going = run.current;
    if (!going) {
      let next = 0;
      const go = () => {
        pops.current = pops.current.filter((pop) => !isOver(pop));
        draw(frame, picture, shown);
        if (pops.current.length || lands.current) next = requestAnimationFrame(go);
      };
      go();
      return () => cancelAnimationFrame(next);
    }
    const { from, by, what, times, start } = going;

    Object.assign(frame.style, { width: "", height: "" });
    const box = sizeOf(frame);
    const reshapes = Math.abs(box.width - from.box.width) > 1 || Math.abs(box.height - from.box.height) > 1;
    const isShown = Math.abs(box.width - shown.width / times) <= 1 && Math.abs(box.height - shown.height / times) <= 1;
    const full = isShown ? shown : { width: Math.round(box.width * times), height: Math.round(box.height * times) };
    const to = by || !moves(from.picture.behind, picture.behind) ? drawScene(picture, full, times) : undefined;
    const front = document.createElement("canvas");

    let next = 0;
    const stop = () => {
      run.current = now.current = undefined;
      Object.assign(frame.style, { width: "", height: "" });
      setCount(0);
      if (!isShown) onShown(full);
      draw(frame, picture, full);
    };
    const go = () => {
      const passed = (performance.now() - start) / TIMES[what];
      if (passed >= 1) return stop();
      const at = smooth(Math.max(0, passed));
      const page = { width: between(from.box.width, box.width, at), height: between(from.box.height, box.height, at) };
      const size = { width: Math.round(page.width * times), height: Math.round(page.height * times) };
      const lies = to ? undefined : onItsWay(from, { picture, box }, at);
      const scene = !to ? drawMoved(from.picture.behind, picture.behind, lies!, at, page, size) : by ? beside(from.scene, to, by, bounce(Math.max(0, passed)), size) : turns(from.picture.behind, picture.behind) ? narrowed(at < 0.5 ? from.scene : to, at, size) : cover(to, size);
      const half = place(from, { picture, box }, at, page);
      draw(front, half, size);
      if (reshapes) Object.assign(frame.style, { width: `${page.width}px`, height: `${page.height}px` });
      if (frame.width !== size.width || frame.height !== size.height) Object.assign(frame, size);
      const context = frame.getContext("2d")!;
      context.clearRect(0, 0, size.width, size.height); // a scene that turns round leaves its sides empty
      context.drawImage(scene, 0, 0);
      context.drawImage(front, 0, 0);
      now.current = { picture: { ...half, behind: picture.behind }, box: page, scene, lies };
      next = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(next);
  }, [canvas, picture, shown, selected, count, onShown, quiet]);

  return {
    changes: count > 0,
    /** Call it right before the picture changes. */
    begin: (what: Change, by?: number) => {
      const frame = canvas.current;
      if (!frame || !picture || !shown?.width || isStill()) return;
      const box = sizeOf(frame);
      if (!(box.width > 0)) return; // not laid out, so there is nothing to see
      const times = run.current?.times ?? shown.width / box.width;
      const from = now.current ?? { picture, box, scene: drawScene(picture, shown, times) };
      run.current = { what, from, by, times, start: performance.now() };
      setCount((old) => old + 1);
    },
  };
}

/** Those that come or leave now, beside the ones still at it. */
function listPops(pops: Pop[], before: Placed[], now: Placed[], quiet: number): Pop[] {
  if (!before.length || isStill()) return [];
  const has = (all: Placed[], key?: number) => all.some((one) => one.key === key);
  const comes = now.filter(({ key = 0 }) => key > quiet && !has(before, key)).map(({ key = 0 }) => ({ key, start: performance.now() + POP.wait }));
  const leaves = before.flatMap((sticker, i) => (has(now, sticker.key) ? [] : [{ key: sticker.key ?? 0, leaves: { sticker, above: i }, start: performance.now() }]));
  return [...pops.filter((pop) => pop.leaves || has(now, pop.key)), ...comes, ...leaves];
}

/** The stickers at the size they have right now, with those on their way out among them. */
function popped(stickers: Placed[], pops: Pop[]): Placed[] {
  if (!pops.length) return stickers;
  const at = (one: Placed, pop?: Pop) => (pop ? { ...one, place: { ...one.place, times: one.place.times * size(pop) } } : one);
  const all = stickers.map((one) => at(one, pops.find(({ key, leaves }) => !leaves && key === one.key)));
  for (const pop of pops) if (pop.leaves) all.splice(pop.leaves.above, 0, at(pop.leaves.sticker, pop));
  return all;
}

const sizeOf = (frame: HTMLElement): Size => {
  const { width, height } = getComputedStyle(frame);
  return { width: parseFloat(width), height: parseFloat(height) };
};

/** Every sticker on its way, on a picture of the size that the frame has now. A turned one gets narrow, then wide again the other way round. */
function place(from: Still, to: Stands, at: number, page: Size): Picture {
  const [before, after] = [from, to].map(({ picture, box }) => box.width / picture.size.width); // the page's pixels for each of the picture's
  const scale = between(before, after, at);
  const size = { width: page.width / scale, height: page.height / scale };
  return {
    size,
    behind: undefined,
    stickers: to.picture.stickers.map((one) => {
      const was = from.picture.stickers.find(({ key }) => key === one.key) ?? one;
      // Both frames have the same middle, so places are measured from there.
      const along = (part: "x" | "y", long: "width" | "height") => 0.5 + between((was.place[part] - 0.5) * from.box[long], (one.place[part] - 0.5) * to.box[long], at) / page[long];
      const isOther = was.whole !== one.whole;
      return {
        ...(isOther && at < 0.5 ? was : one),
        place: { x: along("x", "width"), y: along("y", "height"), times: between(was.place.times * before, one.place.times * after, at) / scale },
        narrow: isOther ? narrow(at) : undefined,
      };
    }),
  };
}

const isSame = (from: Behind, to: Behind) =>
  !!from && !!to && ("photo" in from && "photo" in to ? from.photo === to.photo : "pixels" in from && "pixels" in to && !!from.view && from.view.name === to.view?.name);
const isTurned = (behind: Behind) => !!behind && !!("photo" in behind ? behind.turned : "view" in behind && behind.view?.turned);
/** The same photo or meadow, the same way round, only goes to its new place. */
const moves = (from: Behind, to: Behind) => isSame(from, to) && isTurned(from) === isTurned(to);
/** It is the same one the other way round. */
const turns = (from: Behind, to: Behind) => isSame(from, to) && isTurned(from) !== isTurned(to);
/** How wide something is of its own width, halfway round and back. */
const narrow = (at: number) => Math.abs(Math.cos(Math.PI * at));

/** A scene that turns round where it is, as a sticker does. */
function narrowed(scene: HTMLCanvasElement, at: number, size: Size) {
  const canvas = Object.assign(document.createElement("canvas"), size);
  const width = size.width * narrow(at);
  canvas.getContext("2d")!.drawImage(scene, (size.width - width) / 2, 0, width, size.height);
  return canvas;
}

type Stands = Pick<Still, "picture" | "box">;

/** Where all of the photo or the meadow lies on the page, measured from the frame's middle. */
function lying({ picture: { behind, size }, box }: Stands): Box {
  const scale = box.width / size.width;
  const at = behind && "photo" in behind ? photoBox(behind.place, behind.photo, size) : viewBox(behind as Scenery);
  return { x: (at.x - size.width / 2) * scale, y: (at.y - size.height / 2) * scale, width: at.width * scale, height: at.height * scale };
}

type Scenery = { unit: number; view: View };
const viewBox = ({ unit, view: { x, y, whole } }: Scenery): Box => ({ x: -x * unit, y: -y * unit, width: whole.width * unit, height: whole.height * unit });

function onItsWay(from: Still, to: Stands, at: number): Box {
  const [start, end] = [from.lies ?? lying(from), lying(to)];
  return { x: between(start.x, end.x, at), y: between(start.y, end.y, at), width: between(start.width, end.width, at), height: between(start.height, end.height, at) };
}

/** The photo or the meadow, lying there. */
function drawMoved(old: Behind, behind: Behind, { x, y, width, height }: Box, at: number, page: Size, size: Size) {
  const canvas = Object.assign(document.createElement("canvas"), size);
  const context = canvas.getContext("2d")!;
  context.scale(size.width / page.width, size.height / page.height);
  context.translate(page.width / 2, page.height / 2);
  if (behind && "photo" in behind) {
    if (behind.turned) context.scale(-1, 1);
    context.imageSmoothingQuality = "high";
    context.drawImage(behind.photo, x, y, width, height);
    return canvas;
  }
  const [before, after] = [old, behind].map((one) => (one as Scenery).view);
  if (after.turned) context.scale(-1, 1);
  context.imageSmoothingEnabled = false;
  context.drawImage(drawn(before.whole), x, y, width, height);
  // Only the gap in the fence is another one. It opens from the middle.
  context.beginPath();
  context.rect(x + (width * (1 - at)) / 2, y, width * at, height);
  context.clip();
  if (before.whole !== after.whole) context.drawImage(drawn(after.whole), x, y, width, height);
  return canvas;
}

/** What is behind the sprite, alone. Nothing at all is the squares that the styles show there. */
function drawScene({ behind, size }: Picture, shown: Size, times: number) {
  const canvas = document.createElement("canvas");
  drawPicture(canvas, { size, behind, stickers: [] }, shown);
  if (behind) return canvas;
  const context = canvas.getContext("2d")!;
  const square = 12 * times;
  for (let y = 0; y * square < shown.height; y++)
    for (let x = 0; x * square < shown.width; x++) {
      context.fillStyle = (x + y) % 2 ? "#c9cde0" : "#fff";
      context.fillRect(x * square, y * square, square + 1, square + 1);
    }
  return canvas;
}

/** The scene over all of a frame of another shape. */
function cover(scene: HTMLCanvasElement, size: Size) {
  const canvas = Object.assign(document.createElement("canvas"), size);
  const times = Math.max(size.width / scene.width, size.height / scene.height);
  const [width, height] = [scene.width * times, scene.height * times];
  canvas.getContext("2d")!.drawImage(scene, (size.width - width) / 2, (size.height - height) / 2, width, height);
  return canvas;
}

/** The old scene on its way out and the new one behind it. Where the new one has gone too far, its own mirror image goes on past its edge. */
function beside(from: HTMLCanvasElement, to: HTMLCanvasElement, by: number, at: number, { width, height }: Size) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d")!;
  const x = Math.round(by * (1 - at) * width);
  if (at < 1) context.drawImage(from, x - by * width, 0, width, height);
  context.drawImage(to, x, 0, width, height);
  if (at > 1) {
    context.translate(x + (by > 0 ? 2 : 0) * width, 0);
    context.scale(-1, 1);
    context.drawImage(to, 0, 0, width, height);
  }
  return canvas;
}
