"use client";

import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Look } from "@/lib/look";
import { type Box, photoBox } from "@/lib/scene";
import { type Pixels, sticker } from "@/lib/sticker";
import { useLook } from "../lineup/lineup";
import machine from "./machine.module.css";
import type { Stage } from "./move";
import output from "./output.module.css";
import { paint } from "./paint";
import { controlsOf, pastEnd } from "./parts";
import { GROW, grows } from "./pill";
import { bounds, corner, drawPicture, type Picture, readPixels } from "./picture";
import { isStill, settle, shift, turnBack } from "./reshape";

/** Where the way starts, in the window: the sprite, with the room its outline and shadow take, and the photo. */
export type Start = {
  sprite: Box;
  /** The sprite with its outline and shadow, as the finished screen has it too. */
  image?: HTMLCanvasElement;
  /** The box behind the sprite after a reload, which shrinks away as it leaves. With a photo the sprite stands on that. */
  tile?: Box;
  /** After a reload there is none, and the box itself becomes the picture. */
  photo?: HTMLImageElement;
  /** What shows of the photo, and where all of it would be. */
  frame: Box;
  whole: Box;
  /** The color of the line round it. */
  line: string;
};

type Props = {
  stage: Extract<Stage, "fall" | "arrive">;
  sprite: string;
  /** What the finished screen has drawn on its picture, once it has. */
  drawnRef: RefObject<Picture | undefined>;
  /** For the video on /screens: the sprite is there already and only travels, from here. */
  from?: Start;
};

/** The part of the sprite's travel in which the box behind it goes. */
const TILE_GONE = 0.5;

type Fall = { image: HTMLCanvasElement; figure: Box; pixels: { x: number; y: number; color: string; from: number }[] };

const smooth = (at: number) => (at < 0.5 ? 4 * at ** 3 : 1 - (2 - 2 * at) ** 3 / 2);
const mix = (from: number, to: number, at: number) => from + (to - from) * at;
const between = (a: Box, b: Box, at: number): Box => ({ x: mix(a.x, b.x, at), y: mix(a.y, b.y, at), width: mix(a.width, b.width, at), height: mix(a.height, b.height, at) });
export const boxOf = (element: Element): Box => {
  const { left: x, top: y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

/**
 * The sprite's way to the finished screen: its pixels fall over the photo into the box at its corner, and then it travels to its place on the picture while the photo grows into it.
 * All of it is drawn on one canvas over the page, which stays while the one screen becomes the other. The picture itself shows once the way is over.
 */
export function Entrance({ stage, sprite, drawnRef, from: given }: Props) {
  const { look } = useLook();
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef(given);

  // The fall. The last thing it drew is where the travel starts.
  useEffect(() => {
    if (stage !== "fall" || isStill()) return;
    drawnRef.current = undefined; // can still be the sprite before
    let frame = 0;
    let gone = false;
    readPixels(sprite).then((read) => {
      if (gone || !read) return;
      const made = scatter(asSticker(read), look);
      const landed = document.createElement("canvas");
      Object.assign(landed, { width: made.image.width, height: made.image.height });
      const began = performance.now();
      let next = 0;
      const go = () => {
        const context = clear(canvas.current!);
        const making = measure();
        if (!making) return;
        const { box, ...rest } = making;
        const top = rest.frame.y; // the photo's, or the box's own without one
        const time = performance.now() - began;
        const down = time >= look.fall;
        const { x, y, width, height } = inBox(box, made.figure, look);
        const one = width / made.figure.width;
        const { figure, image } = made;
        start.current = { ...rest, tile: rest.photo ? undefined : box, image, sprite: { x: x - figure.x * one, y: y - figure.y * one, width: image.width * one, height: image.height * one } };
        context.save();
        context.beginPath();
        context.rect(box.x, top, box.width, box.y + box.height - top);
        context.clip();
        // What has landed is one picture, so only the pixels in the air are drawn one by one.
        const still = landed.getContext("2d")!;
        for (; next < made.pixels.length && time >= made.pixels[next].from + look.pixelDrop; next++) {
          still.fillStyle = made.pixels[next].color;
          still.fillRect(made.pixels[next].x, made.pixels[next].y, 1, 1);
        }
        context.drawImage(down ? made.image : landed, made.figure.x, made.figure.y, made.figure.width, made.figure.height, x, y, width, height);
        for (let i = next; !down && i < made.pixels.length && time > made.pixels[i].from; i++) {
          const pixel = made.pixels[i];
          const to = y + (pixel.y - made.figure.y) * one;
          context.fillStyle = pixel.color;
          context.fillRect(x + (pixel.x - made.figure.x) * one, mix(top - one, to, ((time - pixel.from) / look.pixelDrop) ** 2), one, one);
        }
        context.restore();
        frame = requestAnimationFrame(go);
      };
      go();
    });
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, [stage, sprite, look, drawnRef]);

  // The travel. The finished screen is there now, and its picture stays hidden until the sprite and the photo have reached it.
  useLayoutEffect(() => {
    const from = start.current;
    if (stage !== "arrive" || isStill() || !from) return;
    const page = document.querySelector<HTMLElement>("[data-machine]")!;
    const picture = page.querySelector<HTMLCanvasElement>(`.${output.picture}`)!;
    const parts = [...page.querySelectorAll<HTMLElement>(`.${output.shapes}, .${output.arrow}, .${output.controls} > *, .${machine.keys} > *`)];
    const flips = (part: HTMLElement) => part.matches(`.${output.shapes}`);
    const screen = page.querySelector<HTMLElement>("[data-screen]")!;
    const keys = page.querySelector<HTMLElement>(`.${machine.keys}`)!;
    // The keys come from both ends, so that neither lies on the other.
    const slides = new Map<HTMLElement, number>([...controlsOf(screen).map(({ part, side }) => [part, pastEnd(part, screen, side)] as const), ...([...keys.children] as HTMLElement[]).map((part, i) => [part, pastEnd(part, page, i ? 1 : -1)] as const)]);
    const controls = parts.map((part, i) => {
      const [delay, far] = [look.controlsAt + i * look.stagger, slides.get(part)];
      if (far !== undefined) return shift(part, far, 0, { delay, duration: look.control, easing: "cubic-bezier(0.3, 0.2, 0.3, 1)" });
      return settle(part, flips(part) ? FLIP : GROW, { delay, duration: look.control * (flips(part) ? 2.5 : 1), easing: "cubic-bezier(0.2, 1.25, 0.4, 1)" });
    });
    // The pill waits until the sprite has landed. One that stood there before stays.
    const pill = page.querySelector<HTMLElement>("[data-pill]");
    if (pill && !pill.matches("[data-stays], [data-gone]")) controls.push(settle(pill, GROW, { ...grows, delay: look.travel }));
    controls.forEach((control) => control.pause());
    picture.style.visibility = "hidden";
    let began: number | undefined;
    let { image } = from;
    let scene: HTMLCanvasElement | undefined; // what is behind the sprite, where no photo grows into it
    const buddies = new Map<Pixels, HTMLCanvasElement>();
    const well = getComputedStyle(picture).backgroundColor;
    let next = 0;
    const show = () => {
      picture.style.visibility = "";
      clear(canvas.current!);
    };
    const go = () => {
      const to = drawnRef.current;
      if (to && began === undefined) {
        began = performance.now();
        image = paint(document.createElement("canvas"), to.stickers.at(-1)!.whole);
        if (!from.photo) drawPicture((scene = document.createElement("canvas")), { ...to, stickers: [] }, { width: picture.width, height: picture.height });
        controls.forEach((control) => control.play());
      }
      const time = began === undefined ? 0 : Math.min((performance.now() - began) / look.travel, 1);
      if (time === 1) return show();
      const context = clear(canvas.current!);
      const at = smooth(time);
      // Measured each time, because the machine itself is still on its way.
      const frameNow = boxOf(picture);
      const zoom = frameNow.width / picture.offsetWidth; // the video's page is drawn larger
      const scale = to ? frameNow.width / to.size.width : 1;
      const placed = (box: Box): Box => ({ x: frameNow.x + box.x * scale, y: frameNow.y + box.y * scale, width: box.width * scale, height: box.height * scale });

      const frame = to ? between(from.frame, frameNow, at) : from.frame;
      // The dark box the sprite stood in stays where it was and shrinks away, before the photo gets there.
      context.fillStyle = well;
      const left = 1 - smooth(Math.min(time / TILE_GONE, 1));
      if (from.tile && left) {
        const { x, y, width, height } = from.tile;
        rounded(context, { x: x + (width * (1 - left)) / 2, y: y + (height * (1 - left)) / 2, width: width * left, height: height * left }, 9 * zoom * left);
        context.fill();
      }

      const photo = to?.behind && "photo" in to.behind ? { image: to.behind.photo, at: between(from.whole, placed(photoBox(to.behind.place, to.behind.photo, to.size)), at) } : { image: from.photo ?? scene, at: from.photo ? from.whole : cover(frame, frameNow) };
      const radius = mix(13, 9, at) * zoom;
      context.save();
      rounded(context, frame, radius);
      context.fill();
      // Without a photo to grow, the scene opens from a slit across its middle.
      const open = from.photo ? 1 : at;
      const shown = { ...frame, y: frame.y + (frame.height * (1 - open)) / 2, height: frame.height * open };
      rounded(context, shown, radius);
      context.clip();
      context.imageSmoothingQuality = "high";
      if (photo.image) context.drawImage(photo.image, photo.at.x, photo.at.y, photo.at.width, photo.at.height);
      // The buddies of the video on /screens come with the photo.
      context.globalAlpha = at;
      to?.stickers.slice(0, -1).forEach(({ whole }, i) => {
        if (!buddies.has(whole)) buddies.set(whole, paint(document.createElement("canvas"), whole));
        const { x, y, width, height } = placed(boxIn(to, i));
        context.drawImage(buddies.get(whole)!, x, y, width, height);
      });
      context.globalAlpha = 1;
      context.restore();
      context.strokeStyle = from.line;
      context.globalAlpha = from.photo ? mix(1, 0.45, at) : 0.45; // the picture's own line is as faint
      context.lineWidth = 2 * zoom;
      rounded(context, shown, radius, zoom * at);
      if (open) context.stroke();
      context.globalAlpha = 1;

      if (image) {
        const { x, y, width, height } = to ? between(from.sprite, placed(boxIn(to, -1)), at) : from.sprite;
        context.imageSmoothingEnabled = false;
        context.drawImage(image, x, y - look.lift * zoom * 4 * time * (1 - time), width, height);
      }
      // This canvas lies over the whole page, and the pill over the photo: it shows through a hole in its shape.
      const hole = pill && boxOf(pill);
      if (hole?.width) {
        context.globalCompositeOperation = "destination-out";
        rounded(context, hole, hole.height / 2);
        context.fill();
        context.globalCompositeOperation = "source-over";
      }
      next = requestAnimationFrame(go);
    };
    go();
    return () => {
      cancelAnimationFrame(next);
      // After "New photo" the ones that are still on their way in go back out. Else one that waits for the picture would stay out of sight.
      queueMicrotask(() => {
        if (page.dataset.stage === "unturn" && !isStill()) turnBack(controls.filter((control) => control.playState !== "idle"), look.swap / 2);
        controls.forEach((control) => control.cancel());
      });
      show();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the way starts once, when the finished screen comes
  }, [stage]);

  return createPortal(<canvas ref={canvas} className={machine.entrance} aria-hidden="true" />, document.body);
}

/** The pill of shapes on the machine's upper edge is let down on ropes that lie over the machine: it comes forward flat on the machine's top, tips over the edge and slides down the front into its place. The edge is where they turn (output.module.css). */
export const FLIP: Keyframe[] = [
  { transform: "perspective(600px) rotateX(90deg) translateY(-40px)" },
  { transform: "perspective(600px) rotateX(90deg) translateY(-18px)", offset: 0.3 },
  { transform: "perspective(600px) rotateX(0deg) translateY(0px)" },
];

/** The place of one sticker on the picture, with the room for its outline and shadow. The last one is the sprite's, which is in front as it comes. */
function boxIn({ stickers, size }: Picture, i: number): Box {
  const made = stickers.at(i)!;
  const { x, y, times } = corner(made, size);
  return { x, y, width: made.whole.width * times, height: made.whole.height * times };
}

/** As the finished screen starts: with a thin outline and the shadow. */
export const asSticker = (sprite: Pixels) => sticker(sprite, 1, true);

/** When each pixel starts to fall: the lower rows first, and more or less mixed. */
export function scatter(made: Pixels, { fall, pixelDrop, scatter: mixed }: Look): Fall {
  const figure = bounds(made);
  const pixels: Fall["pixels"] = [];
  for (let y = figure.y; y < figure.y + figure.height; y++)
    for (let x = figure.x; x < figure.x + figure.width; x++) {
      const [red, green, blue, alpha] = made.data.subarray((y * made.width + x) * 4);
      if (!alpha) continue;
      const row = (figure.y + figure.height - 1 - y) / figure.height;
      pixels.push({ x, y, color: `rgb(${red} ${green} ${blue} / ${alpha / 255})`, from: Math.max(fall - pixelDrop, 0) * mix(row, Math.random(), mixed / 100) });
    }
  return { image: paint(document.createElement("canvas"), made), figure, pixels: pixels.sort((a, b) => a.from - b.from) };
}

/** Where the sprite stands in the box: in its middle, each of its pixels a whole number of the window's. */
function inBox(box: Box, figure: Box, { fallSize }: Look): Box {
  const dot = 1 / devicePixelRatio;
  const most = Math.min(box.width / figure.width, box.height / figure.height) * (fallSize / 100);
  const one = Math.max(Math.floor(most / dot), 1) * dot;
  const [width, height] = [figure.width * one, figure.height * one];
  const whole = (value: number) => Math.round(value / dot) * dot;
  return { x: whole(box.x + (box.width - width) / 2), y: whole(box.y + (box.height - height) / 2), width, height };
}

/** All of something in the shape of `shape`, as large as it takes to fill the frame. */
function cover(frame: Box, shape: Box): Box {
  const times = Math.max(frame.width / shape.width, frame.height / shape.height);
  const [width, height] = [shape.width * times, shape.height * times];
  return { x: frame.x + (frame.width - width) / 2, y: frame.y + (frame.height - height) / 2, width, height };
}

/** The box that the sprite lands in, and the photo before it, if there is one. Undefined once the making screen is gone. */
function measure(): (Omit<Start, "sprite" | "tile"> & { box: Box }) | undefined {
  const page = document.querySelector("[data-machine]");
  const box = page?.querySelector(`.${machine.blank}`);
  const photo = page?.querySelector<HTMLImageElement>("[data-photo] img");
  if (!page || !box) return;
  const place = boxOf(box);
  return { box: place, ...(photo ? photoAt(photo) : { frame: place, whole: place }), line: getComputedStyle(page.querySelector(`.${machine.edge} rect`)!).stroke };
}

/** A photo that fills its place, as `object-fit: cover` lays it out. */
export function photoAt(photo: HTMLImageElement): Pick<Start, "photo" | "frame" | "whole"> {
  const frame = boxOf(photo);
  const { naturalWidth, naturalHeight } = photo;
  const times = Math.max(frame.width / naturalWidth, frame.height / naturalHeight);
  const [across, down] = getComputedStyle(photo).objectPosition.split(" ").map((part) => parseFloat(part) / 100);
  const [width, height] = [naturalWidth * times, naturalHeight * times];
  return { photo, frame, whole: { x: frame.x + (frame.width - width) * across, y: frame.y + (frame.height - height) * down, width, height } };
}

/** Empties the canvas, which is as large as the window, and measures in the page's pixels from here on. */
function clear(canvas: HTMLCanvasElement) {
  const [width, height] = [Math.round(canvas.offsetWidth * devicePixelRatio), Math.round(canvas.offsetHeight * devicePixelRatio)];
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const context = canvas.getContext("2d")!;
  context.resetTransform();
  context.clearRect(0, 0, width, height);
  context.scale(devicePixelRatio, devicePixelRatio);
  context.imageSmoothingEnabled = false;
  return context;
}

function rounded(context: CanvasRenderingContext2D, { x, y, width, height }: Box, radius: number, out = 0) {
  context.beginPath();
  context.roundRect(x - out, y - out, width + 2 * out, height + 2 * out, radius);
}
