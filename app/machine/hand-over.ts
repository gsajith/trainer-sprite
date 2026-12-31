import { LOOK } from "@/lib/look";
import { wasShown } from "../over";
import type { Coins } from "./buy";
import styles from "./machine.module.css";
import { FLIPS_AWAY } from "./flip";
import { GROW, grows, reword, SHRINK, shrinks } from "./pill";
import { isStill } from "./reshape";

/*
 * One machine across the pages. Each page draws its own, so when one page takes the place of another, its machine starts on the pixels
 * where the last one stood and goes to its own place, and what was on that one fades on it. All of that is set up before the browser
 * paints, so no frame has two machines or none.
 */

type Standing = { stage: HTMLElement; path: string; said: { current: unknown } };
type Rect = { x: number; y: number; width: number; height: number };
type Part = { node: HTMLElement; copy: HTMLElement; at: Rect };
type Left = { stage: HTMLElement; path: string; machine: Rect; screen: Part; dark: boolean; sign?: Part; tail: Part[]; pill?: Part; box?: Part; logo: Logo };
type Logo = { x: number; y: number; wide: number; tilt: string };

/** The machines on the page, the one in view last: a policy page's lies over the one below. */
const standing: Standing[] = [];
/** The machine that was in view until this commit. */
let last: Left | undefined;
const inView = () => standing.findLast(({ stage }) => stage.isConnected);
let asked = false;
/** How far the row in the box was scrolled when that was last in view. */
let scrolled = 0;
/** Undoes what still moves. */
let stop = () => {};

/** Not for somebody who asked for no motion, nor after a swipe back that the browser has shown by itself. */
const moves = () => !isStill() && !wasShown();

/** The machine's place in the window, or its part's. */
const rect = (part: Element): Rect => {
  const { x, y, width, height } = part.getBoundingClientRect();
  return { x, y, width, height };
};

/** A copy that looks as the part does now, also halfway through a move. It can't be pressed. */
function copyOf(part: HTMLElement): HTMLElement {
  const copy = part.cloneNode(true) as HTMLElement;
  const [from, to] = [part, copy].map((one) => [one, ...one.querySelectorAll<HTMLElement>("*")]);
  for (const move of part.getAnimations({ subtree: true })) {
    const { target, pseudoElement } = move.effect as KeyframeEffect;
    const at = pseudoElement ? -1 : from.indexOf(target as HTMLElement);
    if (at < 0) continue;
    const { transform, translate, scale, opacity, visibility, clipPath, height } = getComputedStyle(from[at]);
    Object.assign(to[at].style, { transform, translate, scale, opacity, visibility, clipPath, height, animation: "none", transition: "none" });
  }
  // A copied canvas is empty.
  from.forEach((one, i) => one instanceof HTMLCanvasElement && one.width && one.height && (to[i] as unknown as HTMLCanvasElement).getContext("2d")?.drawImage(one, 0, 0));
  copy.inert = true;
  copy.ariaHidden = "true";
  return copy;
}

const partsOf = (stage: HTMLElement) => {
  const machine = stage.querySelector<HTMLElement>("[data-machine]")!;
  const next = machine.nextElementSibling as HTMLElement | null;
  const all = [...machine.children] as HTMLElement[];
  const screen = all.find((one) => one.matches("[data-screen], :has([data-screen])"))!; // while signing in, only a folded part of it has the mark
  return {
    machine,
    screen,
    sign: machine.firstElementChild as HTMLElement,
    tail: all.slice(all.indexOf(screen) + 1).filter((one) => !one.ariaHidden && one.offsetHeight), // not what a move has added
    pill: machine.querySelector<HTMLElement>(":scope > [data-pill]:not([data-gone])"),
    box: next?.matches("section") && !next.ariaHidden ? next : null, // not the last page's, on its way out
    logo: stage.querySelector("h1")!,
  };
};

const logoAt = (logo: HTMLElement): Logo => {
  const { x, y, width, height } = rect(logo);
  const { scale, rotate } = getComputedStyle(logo);
  return { x: x + width / 2, y: y + height / 2, wide: logo.offsetWidth * (parseFloat(scale) || 1), tilt: rotate };
};

function leave({ stage, path }: Standing): Left {
  const { machine, screen, sign, tail, pill, box, logo } = partsOf(stage);
  if (box) scrolled = box.querySelector("ul")!.scrollLeft;
  const part = (node: HTMLElement): Part => ({ node, copy: copyOf(node), at: rect(node) });
  return {
    stage,
    path,
    machine: rect(machine),
    screen: part(screen),
    dark: screen.matches(`.${styles.screen}`),
    sign: getComputedStyle(sign).visibility === "hidden" ? undefined : part(sign),
    tail: tail.map(part),
    pill: pill ? part(pill) : undefined,
    box: box ? part(box) : undefined,
    logo: logoAt(logo),
  };
}

/** A machine comes into view. Call it in a layout effect: the way back from it is what to call as it goes. */
export function stand(stage: HTMLElement, said: { current: unknown }): () => void {
  const one = { stage, path: location.pathname, said };
  const top = inView();
  if (top) last ??= leave(top);
  standing.push(one);
  ask();
  return () => {
    if (inView() === one) last ??= leave(one);
    standing.splice(standing.indexOf(one), 1);
    ask();
  };
}

/** Once the whole commit is through, with the page scrolled to where it opens, and before it is painted. */
function ask() {
  if (asked) return;
  asked = true;
  queueMicrotask(() => {
    asked = false;
    const from = last;
    const to = inView();
    last = undefined;
    if (!from || from.stage === to?.stage) return;
    stop();
    if (to && from.path !== to.path && moves()) take(from, to.stage);
  });
}

/** What the sign says on the machine in view, for the next one's sign, which turns from there. */
export const lastSaid = () => (standing.length && moves() ? inView()?.said.current : undefined);

/** How the machine in view stands, for the next page's: with the pack keys or without them, and with which examples. The next one starts like that and changes as it would on one page. */
export function startsAs(): { buying: boolean; coins?: Coins; first: number } | undefined {
  const screen = standing.length && moves() ? inView()?.stage.querySelector<HTMLElement>("[data-buying]") : null;
  if (!screen || screen.dataset.open === "true" || screen.dataset.coins === "added") return undefined;
  return { buying: screen.dataset.buying === "true", coins: screen.dataset.coins ? {} : undefined, first: Number(screen.querySelector<HTMLElement>("[data-first]")?.dataset.first ?? 0) };
}

/** How far past the window's edge a machine that is taller counts. */
const PAST = 48;
const px = (value: number) => `${value}px`;

/** The new box's pictures take a moment, so the old box lies on it until they are there. One that doesn't load holds it for 3 seconds. */
function cover(box: HTMLElement, { node, copy }: Part) {
  const old = node.isConnected ? copy : node; // its own pictures are drawn already
  old.querySelector(":scope > section")?.remove(); // one that lay on that
  Object.assign(old.style, { position: "absolute", inset: "calc(-1 * var(--border))", margin: "0" });
  old.inert = true;
  old.ariaHidden = "true";
  box.append(old);
  old.querySelector("ul")!.scrollLeft = scrolled;
  const until = performance.now() + 3000;
  const beside = (one: Rect, other: Rect) => one.x > other.x + other.width || one.x + one.width < other.x;
  const shows = (picture: HTMLImageElement) => old.contains(picture) || beside(rect(picture), rect(box)) || (picture.complete && getComputedStyle(picture).visibility !== "hidden");
  const look = () => {
    if (box.isConnected && performance.now() < until && ![...box.querySelectorAll("img")].every(shows)) return void requestAnimationFrame(look);
    old.remove();
  };
  requestAnimationFrame(look);
}

/** How low the box gets before it shrinks away: as high as its two round corners, so that it stays round to the end. */
const LOW = 48;
/**
 * The box closes as the machine moves `how`: its tiles flip away as on the machine, the words go up, and its lower edge comes up until only a bar is left, which shrinks away.
 * Meanwhile the box itself moves sideways and gets narrower. What is in it doesn't: `aside` is what holds it where it is in the window, at the start and at the end. When it ends at 0, the box opens, which is the same backwards.
 */
function closes(box: HTMLElement, how: KeyframeAnimationOptions, aside: [number, number]): Animation[] {
  const time = Number(how.duration);
  const opens = !box.inert;
  const [title, hint, row] = box.querySelectorAll<HTMLElement>(":scope > :is(h2, p, ul)");
  const run = (part: HTMLElement, frames: Keyframe[], delay: number, duration: number, easing: string) =>
    part.animate(frames, { duration, delay: opens ? time - delay - duration : delay, easing, direction: opens ? "reverse" : "normal", fill: "both" });
  const [flip, gap] = [LOOK.flip, LOOK.flipGap].map((one) => (one * LOOK.back) / 100);
  const [left, right] = [rect(row).x, rect(row).x + rect(row).width];
  const tiles = ([...row.children] as HTMLElement[]).filter((tile) => rect(tile).x < right && rect(tile).x + rect(tile).width > left);
  // By their margins, because Safari moves a `translate` on a clock of its own.
  const hold = (part: HTMLElement) => {
    const [before, after] = [parseFloat(getComputedStyle(part).marginLeft), parseFloat(getComputedStyle(part).marginRight)];
    return part.animate({ marginLeft: aside.map((by) => px(before + by)), marginRight: aside.map((by) => px(after - by)) }, how);
  };

  const tall = box.offsetHeight;
  const below = parseFloat(getComputedStyle(box).marginBottom);
  const up = -row.offsetTop;
  box.dataset.shuts = "";
  // Its margin makes up for the height, so that nothing else on the page moves with it.
  const at = (height: number): Keyframe => ({ height: px(height), marginBottom: px(below + tall - height) });
  return [
    ...(aside[0] !== aside[1] ? [title, hint, ...(row.children as Iterable<HTMLElement>)].map(hold) : []),
    ...tiles.map((tile, i) => run(tile, FLIPS_AWAY, i * gap, flip, "cubic-bezier(0.5, 0, 0.85, 0.45)")),
    ...[title, hint].map((words) => run(words, [{ transform: "translateY(0px)" }, { transform: `translateY(${up}px)` }], 0, time * 0.36, "cubic-bezier(0.45, 0, 0.55, 1)")), // gone before the box's side comes near them
    run(box, [at(tall), at(Math.min(LOW, tall))], time * 0.3, time * 0.5, "cubic-bezier(0.45, 0, 0.55, 1)"),
    run(box, [{ scale: 1, transformOrigin: "50% 0" }, { scale: 0, transformOrigin: "50% 0" }], time * 0.74, time * 0.26, "ease-in"),
  ];
}

/** The machine on `stage` takes over from the one that was there. */
function take(from: Left, stage: HTMLElement) {
  const { machine, screen, sign, tail, pill, box, logo } = partsOf(stage);
  const starts = "starts" in screen.dataset;
  const line = machine.clientTop; // how thick it is
  // It is where the last one was already, so nothing comes in anew.
  if (starts) machine.getAnimations({ subtree: true }).forEach((move) => move instanceof CSSAnimation && move.effect?.getComputedTiming().endTime !== Infinity && move.finish());

  const time = LOOK.swap;
  const how: KeyframeAnimationOptions = { duration: time, easing: "cubic-bezier(0.4, 0, 0.2, 1)" };
  const goes: KeyframeAnimationOptions = { duration: time * 0.35, easing: "ease-in", fill: "forwards" };
  const comes: KeyframeAnimationOptions = { duration: time * 0.5, delay: time * 0.25, easing: "ease-out", fill: "backwards" };
  const all: Animation[] = [];
  const added: HTMLElement[] = [];
  const move = (part: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes, timing = how) => void all.push(part.animate(frames, timing));

  // Everything is measured before anything moves. Of a machine that is taller than the window only the part in view counts.
  const end = { machine: rect(machine), screen: rect(screen), logo: logoAt(logo), tail: tail.map(rect), box: box && rect(box), pill: pill && rect(pill) };
  const foot = innerHeight + PAST;
  const start = { ...from.machine, y: Math.max(from.machine.y, -PAST) };
  start.height = Math.max(Math.min(from.machine.y + from.machine.height, foot) - start.y, 80);
  const high = Math.max(Math.min(end.machine.height, foot - end.machine.y), 80);
  const [x, y] = [start.x - end.machine.x, start.y - end.machine.y];

  // The body. Its margin makes up for the height, so that nothing else on the page moves with it.
  const below = parseFloat(getComputedStyle(machine).marginBottom);
  const rest = end.machine.height;
  move(machine, {
    left: [px(x), "0px"], // not `translate`, which Safari moves on a clock of its own: the box below would come loose
    top: [px(y), "0px"],
    ...(Math.abs(start.height - rest) > 0.5 && { height: [px(start.height), px(high)], marginBottom: [px(below + rest - start.height), px(below + rest - high)] }),
    ...(Math.abs(start.width - end.machine.width) > 0.5 && { width: [px(start.width), px(end.machine.width)] }),
  });
  const lifted = start.y - from.machine.y;
  move(logo, {
    translate: [`${from.logo.x - end.logo.x}px ${from.logo.y + lifted - end.logo.y}px`, "0px 0px"],
    scale: [from.logo.wide / end.logo.wide, 1],
    rotate: [from.logo.tilt, end.logo.tilt],
  });

  const place = ({ copy, at }: Part, inside: HTMLElement, left: number, top: number) => {
    Object.assign(copy.style, { position: "absolute", boxSizing: "border-box", margin: "0", left: px(at.x - left), top: px(at.y - top), right: "auto", bottom: "auto", width: px(at.width), height: px(at.height) });
    inside.append(copy);
    copy.getAnimations({ subtree: true }).forEach((one) => one.effect?.getComputedTiming().endTime !== Infinity && one.finish());
  };
  /** What was on the last machine, cut off at the body's edge. */
  const old = document.createElement("div");
  old.ariaHidden = "true";
  old.className = styles.old;
  machine.append(old);
  added.push(old);
  const fade = (part: Part) => {
    place(part, old, from.machine.x + line, start.y + line);
    move(part.copy, { opacity: [Number(getComputedStyle(part.copy).opacity), 0] }, goes);
  };

  // The sign turns by itself (sign.ts), unless a title stands in for one of the two.
  const dark = screen.matches(`.${styles.screen}`);
  const [was, is] = [from.sign?.node.matches(`.${styles.sign}`), sign.matches(`.${styles.sign}`)];
  if (!(was && is)) {
    if (from.sign) fade(from.sign);
    move(sign, { opacity: [0, 1] }, comes);
  }
  const both = dark && from.dark;
  if (!(starts && from.screen.node.dataset.buying === "true")) fade(from.screen);
  if (both) {
    const [top, tall] = [from.screen.at.y - from.machine.y - (end.screen.y - end.machine.y), from.screen.at.height];
    if (Math.abs(top) > 0.5 || Math.abs(tall - end.screen.height) > 0.5) move(screen, { height: [px(tall), px(end.screen.height)], boxSizing: ["border-box", "border-box"], marginTop: [px(top), "0px"] });
  } else move(screen, { opacity: [0, 1] }, comes);
  const saying = (parts: HTMLElement[]) => parts.map((one) => one.textContent).join();
  if (saying(from.tail.map(({ node }) => node)) !== saying(tail)) {
    from.tail.forEach(fade);
    if (!starts) tail.forEach((part) => move(part, { opacity: [0, 1] }, comes));
  }
  // What is on it passes under this, so that the body's outer edge stays clear and the corners stay round.
  const rim = document.createElement("div");
  rim.ariaHidden = "true";
  rim.className = styles.rim;
  machine.append(rim);
  added.push(rim);
  machine.dataset.moves = "";

  if (pill && !from.pill) move(pill, GROW, { ...grows, delay: time / 2 });
  if (from.pill && !pill) {
    place(from.pill, machine, from.machine.x + line, from.machine.y + line);
    added.push(from.pill.copy);
    move(from.pill.copy, SHRINK, { ...shrinks, fill: "forwards" });
  }
  // From the one corner to the other, on a machine that is on its own way.
  if (pill && from.pill) {
    move(pill, { translate: [`${from.pill.at.x - start.x - end.pill!.x + end.machine.x}px ${from.pill.at.y - start.y - end.pill!.y + end.machine.y}px`, "0px 0px"] });
    if (pill.textContent !== from.pill.copy.textContent) reword(pill, { words: from.pill.copy.firstElementChild!, wide: from.pill.at.width });
  }

  // The words on the grass would lie over a machine that is still lower, and the patch of grass behind them would cut into the box that goes.
  const words = stage.querySelector<HTMLElement>(`.${styles.below}`);
  if (words && ((from.box && !box) || start.height > rest + 1)) move(words, { opacity: [0, 1] }, { duration: time * 0.4, delay: time * 0.7, fill: "backwards" });

  // The box hangs from the machine's lower edge, as wide as the machine, and goes where that goes. A page of text pushes it out of the window like that, and lets it in again. On a page without it whose machine leaves it in view, it closes on the way.
  const last = { ...end.machine, height: high };
  const hang = (part: HTMLElement, at: Rect, gap: number) => {
    const [left, top] = [parseFloat(part.style.left) || 0, parseFloat(part.style.top) || 0]; // a copy has a place of its own
    move(part, { left: [start, last].map((machine) => px(left + machine.x - at.x)), top: [start, last].map((machine) => px(top + machine.y + machine.height + gap - at.y)), width: [px(start.width), px(last.width)] }, { ...how, fill: "forwards" });
  };
  const inView = (machine: Rect) => machine.y + machine.height < innerHeight;
  if (box) {
    box.querySelector("ul")!.scrollLeft = scrolled;
    hang(box, end.box!, end.box!.y - end.machine.y - end.machine.height);
    if (from.box) cover(box, from.box);
    else if (inView(start)) all.push(...closes(box, how, [last.x - start.x, 0]));
  } else if (from.box) {
    const { copy, at } = from.box;
    const page = rect(stage.offsetParent!);
    place(from.box, stage, page.x, page.y);
    copy.querySelector("ul")!.scrollLeft = scrolled;
    added.push(copy);
    hang(copy, at, at.y - from.machine.y - from.machine.height);
    if (inView(last)) all.push(...closes(copy, how, [0, start.x - last.x]));
  }
  // Safari starts each a little later than the one before.
  all.forEach((one) => (one.startTime = document.timeline.currentTime));

  stop = () => {
    all.forEach((one) => one.cancel());
    added.forEach((one) => one.remove());
    delete machine.dataset.moves;
    delete box?.dataset.shuts;
    stop = () => {};
  };
  const mine = stop;
  Promise.all(all.map((one) => one.finished)).then(mine, () => {});
}
