"use client";

import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Look } from "@/lib/look";
import { type Box, photoBox, spriteBox } from "@/lib/scene";
import { type Pixels, sticker } from "@/lib/sticker";
import { useLook } from "../lineup/lineup";
import machine from "./machine.module.css";
import type { Stage } from "./move";
import output from "./output.module.css";
import { paint } from "./paint";
import { bounds, type Picture, readPixels } from "./picture";
import { isStill } from "./reshape";

type Props = {
  stage: Extract<Stage, "fall" | "arrive">;
  sprite: string;
  /** What the finished screen has drawn on its picture, once it has. */
  drawnRef: RefObject<Picture | undefined>;
};

/** What the making screen leaves behind for the way: where the sprite and the photo stood in the window, and how far the page was scrolled. */
type Start = { box: Box; tile: string; frame: Box; photo?: HTMLImageElement; at: Box; line: string };
type Fall = { image: HTMLCanvasElement; figure: Box; pixels: { x: number; y: number; color: string; from: number }[] };

const SMOOTH = (at: number) => (at < 0.5 ? 4 * at ** 3 : 1 - (2 - 2 * at) ** 3 / 2);
export const CURVES: Record<Look["curve"], (at: number) => number> = {
  smooth: SMOOTH,
  quick: (at) => 1 - (1 - at) ** 4,
  past: (at) => 1 + 2.4 * (at - 1) ** 3 + 1.4 * (at - 1) ** 2, // a little past its place, and back
};
const mix = (from: number, to: number, at: number) => from + (to - from) * at;
const between = (a: Box, b: Box, at: number): Box => ({ x: mix(a.x, b.x, at), y: mix(a.y, b.y, at), width: mix(a.width, b.width, at), height: mix(a.height, b.height, at) });
const boxOf = (element: Element): Box => {
  const { left: x, top: y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

/**
 * The sprite's way to the finished screen: its pixels fall into the box where the wait was, and then it travels to its place on the picture while the photo grows into it.
 * All of it is drawn on one canvas over the page, which stays while the one screen becomes the other. The picture itself shows once the way is over.
 */
export function Entrance({ stage, sprite, drawnRef }: Props) {
  const { look } = useLook();
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<Start>(undefined);
  const fall = useRef<Fall>(undefined);

  // The fall. The last thing it drew is where the travel starts.
  useEffect(() => {
    if (stage !== "fall" || isStill()) return;
    drawnRef.current = undefined; // can still be the sprite before
    let frame = 0;
    let gone = false;
    readPixels(sprite).then((read) => {
      if (gone || !read) return;
      const made = (fall.current = scatter(sticker(read, 1, true), look));
      const landed = document.createElement("canvas");
      Object.assign(landed, { width: made.image.width, height: made.image.height });
      const began = performance.now();
      let next = 0;
      const go = () => {
        const from = (start.current = measure() ?? start.current);
        const context = clear(canvas.current!);
        if (!from) return;
        const time = performance.now() - began;
        const all = time >= look.fall;
        const { x, y, width, height } = inBox(from.box, made.figure, look);
        const one = width / made.figure.width;
        context.save();
        context.beginPath();
        context.rect(from.box.x, from.box.y, from.box.width, from.box.height);
        context.clip();
        // What has landed is one picture, so only the pixels in the air are drawn one by one.
        const still = landed.getContext("2d")!;
        for (; next < made.pixels.length && time >= made.pixels[next].from + look.pixelDrop; next++) {
          still.fillStyle = made.pixels[next].color;
          still.fillRect(made.pixels[next].x, made.pixels[next].y, 1, 1);
        }
        context.drawImage(all ? made.image : landed, made.figure.x, made.figure.y, made.figure.width, made.figure.height, x, y, width, height);
        for (let i = next; !all && i < made.pixels.length && time > made.pixels[i].from; i++) {
          const pixel = made.pixels[i];
          const to = y + (pixel.y - made.figure.y) * one;
          context.fillStyle = pixel.color;
          context.fillRect(x + (pixel.x - made.figure.x) * one, mix(from.box.y - one, to, ((time - pixel.from) / look.pixelDrop) ** 2), one, one);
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
    const made = fall.current;
    if (stage !== "arrive" || isStill() || !from || !made) return;
    const page = document.querySelector("[data-machine]")!;
    const picture = page.querySelector<HTMLCanvasElement>(`.${output.picture}`)!;
    const parts = [...page.querySelectorAll<HTMLElement>(`.${machine.new}, .${output.shapes}, .${output.controls} > *, .${machine.keys} > *`)];
    const controls = parts.map((part, i) => part.animate(COMES[look.comes](i), { delay: look.controlsAt + i * look.stagger, duration: look.control, easing: look.comes === "flip" ? "cubic-bezier(0.3, 1.4, 0.6, 1)" : "cubic-bezier(0.2, 1.25, 0.4, 1)", fill: "backwards" }));
    controls.forEach((control) => control.pause());
    picture.style.visibility = "hidden";
    let began: number | undefined;
    let image: HTMLCanvasElement | undefined;
    let frame = 0;
    const show = () => {
      picture.style.visibility = "";
      clear(canvas.current!);
    };
    const go = () => {
      const to = drawnRef.current;
      if (to?.sticker && began === undefined) {
        began = performance.now();
        image = paint(document.createElement("canvas"), to.sticker);
        controls.forEach((control) => control.play());
      }
      const time = began === undefined ? 0 : Math.min((performance.now() - began) / look.travel, 1);
      if (time === 1) return show();
      const context = clear(canvas.current!);
      const at = CURVES[look.curve](time);
      const grown = SMOOTH(time);
      // Measured each time, because the machine itself is still on its way.
      const frameNow = boxOf(picture);
      const scale = to ? frameNow.width / to.size.width : 1;
      const placed = (box: Box): Box => ({ x: frameNow.x + box.x * scale, y: frameNow.y + box.y * scale, width: box.width * scale, height: box.height * scale });

      context.globalAlpha = 1 - Math.min(time * 2.5, 1);
      context.fillStyle = from.tile;
      rounded(context, from.box, 9);
      context.fill();
      context.globalAlpha = 1;

      const frameBox = to ? between(from.frame, frameNow, grown) : from.frame;
      const photo = to?.behind && "photo" in to.behind ? { image: to.behind.photo, at: between(from.at, placed(photoBox(to.behind.place, to.behind.photo, to.size)), grown) } : from.photo && { image: from.photo, at: from.at };
      context.save();
      rounded(context, frameBox, mix(13, 9, grown));
      context.fillStyle = from.tile;
      context.fill();
      context.clip();
      context.imageSmoothingQuality = "high";
      if (photo) context.drawImage(photo.image, photo.at.x, photo.at.y, photo.at.width, photo.at.height);
      context.restore();
      context.strokeStyle = from.line;
      context.globalAlpha = mix(1, 0.45, grown);
      context.lineWidth = 2;
      rounded(context, frameBox, mix(13, 9, grown), 1 * grown);
      context.stroke();
      context.globalAlpha = 1;

      const first = inBox(from.box, made.figure, look);
      const figure = to?.sticker ? bounds(to.sticker) : made.figure;
      const box = to?.sticker ? between(first, placed(spriteBox(to.place, figure, to.size)), at) : first;
      context.imageSmoothingEnabled = false;
      context.drawImage(image ?? made.image, figure.x, figure.y, figure.width, figure.height, box.x, box.y - look.lift * 4 * time * (1 - time), box.width, box.height);
      frame = requestAnimationFrame(go);
    };
    go();
    return () => {
      cancelAnimationFrame(frame);
      show();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the way starts once, when the finished screen comes
  }, [stage]);

  return createPortal(<canvas ref={canvas} className={machine.entrance} aria-hidden="true" />, document.body);
}

/** How a control comes in, by its place in the row of them. */
const COMES: Record<Look["comes"], (i: number) => Keyframe[]> = {
  flip: () => [{ transform: "perspective(500px) rotateX(-95deg)", transformOrigin: "50% 0", opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: "perspective(500px) rotateX(0)", transformOrigin: "50% 0", opacity: 1 }],
  rise: () => [{ transform: "translateY(46px) scale(0.92)", opacity: 0 }, { opacity: 1, offset: 0.45 }, { transform: "none", opacity: 1 }],
  slide: (i) => [{ transform: `translateX(${i % 2 ? -60 : 60}%)`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "none", opacity: 1 }],
};

/** When each pixel starts to fall: the lower rows first, and more or less mixed. */
function scatter(made: Pixels, { fall, pixelDrop, scatter: mixed }: Look): Fall {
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

/** Undefined once the making screen is gone. */
function measure(): Start | undefined {
  const page = document.querySelector("[data-machine]");
  const box = page?.querySelector(`.${machine.blank}`);
  const photo = page?.querySelector<HTMLImageElement>("[data-photo] img");
  if (!page || !box || !photo) return;
  const frame = boxOf(photo);
  // As `object-fit: cover` lays it out.
  const { naturalWidth, naturalHeight } = photo;
  const times = Math.max(frame.width / naturalWidth, frame.height / naturalHeight);
  const [across, down] = getComputedStyle(photo).objectPosition.split(" ").map((part) => parseFloat(part) / 100);
  const [width, height] = [naturalWidth * times, naturalHeight * times];
  const at = { x: frame.x + (frame.width - width) * across, y: frame.y + (frame.height - height) * down, width, height };
  return { box: boxOf(box), tile: getComputedStyle(box).backgroundColor, frame, photo, at, line: getComputedStyle(page.querySelector("[data-photo] rect")!).stroke };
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
