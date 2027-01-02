import { LOOK } from "@/lib/look";
import { wasShown } from "../over";
import type { Coins } from "./buy";
import { FLIP } from "./entrance";
import { AWAY, BACK, FLIPS_AWAY, FLIPS_IN } from "./flip";
import styles from "./machine.module.css";
import output from "./output.module.css";
import { controlsOf, slit } from "./parts";
import { drawPicture, type Picture, pictureOn } from "./picture";
import { GROW, grows, reword, SHRINK, shrinks } from "./pill";
import { isStill, TURNS } from "./reshape";
import { SWAP } from "./swap";
import { between, fly, inFlight, onPicture, onTile, placeOn } from "./travel";

/*
 * One machine across the pages. Each page draws its own, so when one page takes the place of another, its machine starts on the pixels
 * where the last one stood and goes to its own place. What was on that one leaves it, and what is on this one comes right after. All of
 * that is set up before the browser paints, so no frame has two machines or none.
 */

type Standing = { stage: HTMLElement; path: string; said: { current: unknown } };
type Rect = { x: number; y: number; width: number; height: number };
type Part = { node: HTMLElement; copy: HTMLElement; at: Rect };
type Left = {
  stage: HTMLElement;
  path: string;
  machine: Rect;
  screen: Part;
  dark: boolean;
  sign?: Part;
  tail: Part[];
  /** How long each part of the chest still had to pop in, in milliseconds. */
  pops: number[];
  /** What the machine before that had on it, on its way out. */
  late: Part[];
  pill?: Part;
  /** The pill that hangs over the machine's upper edge. */
  hangs?: Part;
  /** What stands under the machine, on the grass. */
  words?: Part;
  /** Without screws. */
  plain: boolean;
  /** The sign over two machines, and the second of those. */
  board?: Part;
  beside?: Part;
  box?: Part;
  /** The sprites in the box's row that are in view, by the address of their pages. */
  tiles: Map<string, Tile>;
  row?: Rect;
  /** What the finished picture showed, and the sprite on it. */
  picture?: Picture;
  sprite?: { image: HTMLCanvasElement; at: Rect };
  /** It was on its way, and so much of the scene showed. */
  flies?: { path: string; open: number };
  logo: Logo;
};
type Tile = { sprite: HTMLElement; at: Rect; columns: number };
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
/** The way that is under way, between these two pages. `back` turns it round for somebody who changes their mind, with the machine of the page they go to instead. */
let under: { from: string; to: string; back: (to: HTMLElement) => void } | undefined;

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
    const names = new Set((move.effect as KeyframeEffect).getKeyframes().flatMap((frame) => Object.keys(frame)));
    const at = pseudoElement ? -1 : from.indexOf(target as HTMLElement);
    if (at < 0) continue;
    const { transform, translate, scale, opacity, visibility, clipPath, height } = getComputedStyle(from[at]);
    Object.assign(to[at].style, { transform, translate, scale, opacity, visibility, clipPath, height, animation: "none", transition: "none" });
    for (const name of ["position", "left", "top", "width"] as const) if (names.has(name)) to[at].style[name] = getComputedStyle(from[at])[name];
  }
  from.forEach((one, i) => {
    const like = to[i];
    // A copied canvas is empty, and a slider stands where it began.
    if (one instanceof HTMLCanvasElement && one.width && one.height) (like as HTMLCanvasElement).getContext("2d")?.drawImage(one, 0, 0);
    if (one instanceof HTMLInputElement) (like as HTMLInputElement).value = one.value;
    if (one instanceof HTMLImageElement) (like as HTMLImageElement).decoding = "sync"; // or it's blank for a frame
    // These have their look from the page around them, which is another one now.
    if (one.matches("[data-flips]")) Object.assign(like.style, { transform: getComputedStyle(one).transform, transition: "none" });
    if (one.matches("[data-finished] > *, [data-finished] canvas")) Object.assign(like.style, { width: px(one.offsetWidth), height: px(one.offsetHeight), boxSizing: "border-box" });
  });
  copy.inert = true;
  copy.ariaHidden = "true";
  return copy;
}

const partsOf = (stage: HTMLElement) => {
  const machine = stage.querySelector<HTMLElement>("[data-machine]")!;
  const next = machine.nextElementSibling as HTMLElement | null;
  const all = [...machine.children] as HTMLElement[];
  const screen = all.find((one) => one.matches("[data-screen]"))!;
  return {
    machine,
    screen,
    sign: machine.firstElementChild as HTMLElement,
    tail: all.slice(all.indexOf(screen) + 1).filter((one) => !one.ariaHidden && one.offsetHeight), // not what a move has added
    pill: machine.querySelector<HTMLElement>(":scope > [data-pill]:not([data-gone])"),
    box: next?.matches("section") && !next.ariaHidden && getComputedStyle(next).visibility !== "hidden" ? next : null, // not the last page's, on its way out, nor one that is away while a sprite is drawn
    logo: stage.querySelector("h1")!,
    hangs: machine.querySelector<HTMLElement>("[data-hangs]"),
    plain: "plain" in machine.dataset,
    // Not the last page's, on their way out.
    board: stage.querySelector<HTMLElement>("[data-board]:not([aria-hidden])"),
    beside: stage.querySelector<HTMLElement>("[data-beside]:not([aria-hidden])"),
    words: [...stage.querySelectorAll<HTMLElement>(`:scope > .${styles.below}`)].find((one) => !one.ariaHidden && !one.querySelector("nav")) ?? null, // the links to the policies stand in the page's corner
  };
};
const pictureIn = (stage: HTMLElement) => stage.querySelector<HTMLCanvasElement>("[data-machine] > [data-finished] canvas[role=img]");

/** The sprites in the box that can be seen, as far as the row is scrolled. */
function tilesIn(box: HTMLElement | null): Map<string, Tile> {
  const row = box?.querySelector("ul");
  if (!row) return new Map();
  const { x, width } = rect(row);
  const all = [...row.querySelectorAll<HTMLElement>("a:has([data-sprite])")].map((link) => {
    const sprite = link.querySelector<HTMLElement>("[data-sprite]")!;
    return [link.getAttribute("href")!, { sprite, at: rect(sprite), columns: Number(sprite.style.getPropertyValue("--columns")) }] as const;
  });
  return new Map(all.filter(([, { at }]) => at.x < x + width && at.x + at.width > x));
}

const logoAt = (logo: HTMLElement): Logo => {
  const { x, y, width, height } = rect(logo);
  const { scale, rotate } = getComputedStyle(logo);
  return { x: x + width / 2, y: y + height / 2, wide: logo.offsetWidth * (parseFloat(scale) || 1), tilt: rotate };
};

/** How the chest and its words pop in, each part's own move. */
const popsOn = (screen: HTMLElement) => [...screen.querySelectorAll(`.${styles.offer} > *`)].map((part) => part.getAnimations({ subtree: true }).find((move) => move instanceof CSSAnimation));
const endOf = (move: Animation) => Number(move.effect!.getComputedTiming().endTime);

function leave({ stage, path }: Standing): Left {
  const { machine, screen, sign, tail, pill, box, logo, hangs, words, plain, board, beside } = partsOf(stage);
  if (box) scrolled = box.querySelector("ul")!.scrollLeft;
  const part = (node: HTMLElement): Part => ({ node, copy: copyOf(node), at: rect(node) });
  const canvas = pictureIn(stage);
  const picture = canvas ? pictureOn(canvas) : undefined;
  const flight = inFlight();
  return {
    stage,
    path,
    machine: rect(machine),
    screen: part(screen),
    dark: screen.matches(`.${styles.screen}`),
    sign: getComputedStyle(sign).visibility === "hidden" ? undefined : part(sign),
    pops: popsOn(screen).map((move) => (move ? endOf(move) - Number(move.currentTime) : 0)),
    tail: tail.map(part),
    pill: pill ? part(pill) : undefined,
    box: box ? part(box) : undefined,
    late: [...machine.querySelectorAll<HTMLElement>(`:scope > .${styles.old} > *`)].map(part),
    hangs: hangs ? part(hangs) : undefined,
    words: words?.offsetHeight ? part(words) : undefined,
    plain,
    board: board ? part(board) : undefined,
    beside: beside ? part(beside) : undefined,
    tiles: tilesIn(box),
    row: box ? rect(box.querySelector("ul")!) : undefined,
    picture,
    sprite: flight ?? (picture?.stickers.length ? onPicture(picture, rect(canvas!)) : undefined),
    flies: flight && { path: flight.path, open: flight.open },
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
    // It came in under a policy page, whose address it saw then.
    if (to && to.path === from.path) to.path = location.pathname;
    if (to && under?.from === to.path && under.to === from.path && moves()) return under.back(to.stage);
    stop();
    // A sprite that is deleted is gone at the same address. Any other new machine there, such as the home page's after signing out, is just there.
    if (to && (from.path !== to.path || to.stage.querySelector("[data-empties]")) && moves()) take(from, to);
  });
}

/** Whether the page that opens is that of a sprite in the box under the machine in view. */
export const openedFromBox = (run: string) => !!standing.length && !!inView()?.stage.querySelector(`section:not([inert]) a[href="/sprite/${run}"]`); // not in the last page's box, on its way out

/** What the sign says on the machine in view, for the next one's sign, which turns from there. */
export const lastSaid = () => (standing.length && moves() ? inView()?.said.current : undefined);

/** How the machine in view stands, for the next page's: with the pack keys or without them, and with which examples. The next one starts like that and changes as it would on one page. */
export function startsAs(): { buying: boolean; coins?: Coins; first: number } | undefined {
  const screen = standing.length && moves() ? inView()?.stage.querySelector<HTMLElement>("[data-buying]") : null;
  const buying = screen?.dataset.buying === "true";
  if (!screen || screen.dataset.open === "true" || (buying && screen.dataset.coins === "added")) return undefined;
  return { buying, coins: buying && screen.dataset.coins ? {} : undefined, first: Number(screen.querySelector<HTMLElement>("[data-first]")?.dataset.first ?? 0) };
}

/** How long a way takes, in milliseconds: between two pages, between two that have the same machine, and with a sprite that travels. */
const [PAGES, SAME] = [700, LOOK.swap];
export const TRAVELS = 900;
/** How long a way waits at most for the picture that it leads to, with the last page still in view. */
const WAITS = 600;
/** How far past the window's edge a machine that is taller counts. */
const PAST = 48;
/** What slides is cut off so far inside the machine's border. */
const CLEAR = 8;
/** What goes behind the shadow under the machine is cut off this far below that, because its edge can lie between two pixels. */
export const CUT = 1;
/** How round the dark screen's corners are, and how deep a machine's shadow is. */
const [ROUND, SHADOW] = [18, 10];
const px = (value: number) => `${Math.round(value * 100) / 100}px`;
const mix = (from: number, to: number, at: number) => from + (to - from) * at;
type Way = (at: number) => number;
/** Starts and stops softly between these two parts of the time. */
const within =
  (from: number, to: number): Way =>
  (at) => {
    const t = Math.min(Math.max((at - from) / (to - from), 0), 1);
    return t * t * (3 - 2 * t);
  };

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
 * The box closes in `time`: its tiles flip away as on the machine, the words go up, and its lower edge comes up until only a bar is left, which shrinks away.
 * Meanwhile the box itself can move sideways and get narrower. What is in it doesn't. With `opens` it is the same backwards, at the end of the `whole` time that the machine moves. Each part ends with that, so that all of them can be turned round at once.
 */
export function closes(box: HTMLElement, opens: boolean, time: number, whole: number): Animation[] {
  const [title, hint, row] = box.querySelectorAll<HTMLElement>(":scope > :is(h2, p, ul)");
  const run = (part: HTMLElement, frames: Keyframe[], delay: number, duration: number, easing: string) =>
    part.animate(frames, { duration, delay: opens ? whole - delay - duration : delay, endDelay: opens ? delay : whole - delay - duration, easing, direction: opens ? "reverse" : "normal", fill: "both" });
  const [flip, gap] = [LOOK.flip, LOOK.flipGap].map((one) => (one * LOOK.back) / 100);
  const [left, right] = [rect(row).x, rect(row).x + rect(row).width];
  const tiles = ([...row.children] as HTMLElement[]).filter((tile) => rect(tile).x < right && rect(tile).x + rect(tile).width > left);
  const tall = box.offsetHeight;
  const below = parseFloat(getComputedStyle(box).marginBottom);
  const up = -row.offsetTop;
  box.dataset.shuts = "";
  // Its margin makes up for the height, so that nothing else on the page moves with it.
  const at = (height: number): Keyframe => ({ height: px(height), marginBottom: px(below + tall - height) });
  return [
    ...tiles.map((tile, i) => run(tile, FLIPS_AWAY, i * gap, flip, AWAY)),
    ...[title, hint].map((words) => run(words, [{ transform: "translateY(0px)" }, { transform: `translateY(${up}px)` }], 0, time * 0.36, "cubic-bezier(0.45, 0, 0.55, 1)")), // gone before the box's side comes near them
    run(box, [at(tall), at(Math.min(LOW, tall))], time * 0.3, time * 0.5, "cubic-bezier(0.45, 0, 0.55, 1)"),
    run(box, [{ scale: 1, transformOrigin: "50% 0" }, { scale: 0, transformOrigin: "50% 0" }], time * 0.7, time * 0.3, "cubic-bezier(0.45, 0, 0.55, 1)"),
  ];
}

/** Pages that lie deeper come in from the right, and the way back is the same the other way. */
const depth = (path: string) => [/^\/$/, /^\/coins$/, /^\/sprite\//, /^\/(?!(privacy|terms|pricing)$)/].findIndex((one) => one.test(path)) + (/^\/(privacy|terms|pricing)$/.test(path) ? 5 : 0);

/** The parts on a dark screen that flip: the tiles, or the chest and its words. A finished picture has none. */
const unitsOf = (screen: HTMLElement) =>
  screen.matches("[data-finished]")
    ? []
    : ([...screen.children] as HTMLElement[])
        .flatMap((one) => (one.matches(`.${styles.examples}, .${styles.offer}`) ? ([...one.children] as HTMLElement[]) : [one]))
        .filter((one) => one.offsetWidth && getComputedStyle(one).visibility !== "hidden" && (one.parentElement!.matches(`.${styles.offer}`) || getComputedStyle(one).opacity !== "0" || one.getAnimations().length)); // one that only starts to come in

/** Which turn each of these has, from the left. One that lies on another goes together with it. */
const inTurn = (places: Rect[]) => {
  let next = 0;
  const turns: number[] = [];
  places.forEach((at, i) => {
    const under = places.findIndex((one, j) => j < i && one.x <= at.x + 1 && one.x + one.width >= at.x + at.width - 1);
    turns.push(under < 0 ? next++ : turns[under]);
  });
  return turns;
};

/** The machine on `stage` takes over from the one that was there. */
function take(from: Left, { stage, path }: Standing) {
  // What a strip says is there as the page comes, or the machine would grow for it once it has arrived.
  const strips = stage.querySelectorAll<HTMLElement>("[data-machine] [data-fold]");
  strips.forEach((strip) => strip.getAnimations({ subtree: true }).forEach((move) => (move instanceof CSSAnimation || move instanceof CSSTransition) && move.finish()));
  const { machine, screen, sign, tail, pill, box, logo, hangs, words, plain, board, beside } = partsOf(stage);
  const starts = "starts" in screen.dataset;
  const line = machine.clientTop; // how thick it is
  // It is where the last one was already, so nothing comes in anew. A chest that was still popping in goes on from there.
  if (starts) {
    const pops = popsOn(screen);
    machine.getAnimations({ subtree: true }).forEach((move) => move instanceof CSSAnimation && move.effect?.getComputedTiming().endTime !== Infinity && move.finish());
    pops.forEach((move, i) => {
      if (!move || !from.pops[i]) return;
      move.play();
      move.currentTime = endOf(move) - from.pops[i];
    });
  }

  const dark = screen.matches(`.${styles.screen}`);
  const both = dark && from.dark;
  if (box) box.querySelector("ul")!.scrollLeft = scrolled;
  const picture = pictureIn(stage);
  /** The sprite goes from its tile to the picture, or back to its tile. */
  const [leftTile, tile] = [from.tiles.get(path), tilesIn(box).get(from.path)];
  const flies = from.flies?.path === (tile ? from.path : path) ? from.flies : undefined; // another one that was in the air is back in its tile
  const arrives = both && !!picture && !!(flies ? from.sprite : leftTile);
  const returns = both && !!from.sprite && !!tile;
  const time = starts ? SAME : arrives || returns || (both && !!picture && !from.picture /* its controls come where the tiles stood */) ? TRAVELS : PAGES;

  const all: Animation[] = [];
  const undo: (() => void)[] = [];
  const own = (part: HTMLElement, frames: Keyframe[] | PropertyIndexedKeyframes, how: KeyframeAnimationOptions) => void all.push(part.animate(frames, how));
  const steps = Math.ceil(time / 16);
  /** Moves a part frame by frame. All that has to stay together is made of the same moments, so nothing comes loose on the way. None of it is a `translate`, which Safari moves on a clock of its own. */
  const film = (part: HTMLElement, frame: (at: number) => Keyframe) => own(part, Array.from({ length: steps + 1 }, (_, i) => frame(i / steps)), { duration: time, fill: "both" });
  const set = (part: HTMLElement, style: Record<string, string>) => {
    for (const [name, value] of Object.entries(style)) {
      const before = part.style.getPropertyValue(name);
      part.style.setProperty(name, value);
      undo.push(() => (before ? part.style.setProperty(name, before) : part.style.removeProperty(name)));
    }
  };
  /** Its place can be moved then. */
  const loose = (part: HTMLElement) => {
    if (getComputedStyle(part).position === "static") set(part, { position: "relative" });
    return parseFloat(getComputedStyle(part).top) || 0;
  };
  const add = <T extends HTMLElement>(inside: HTMLElement, part: T) => {
    inside.append(part);
    undo.push(() => part.remove());
    return part;
  };
  const layer = (name: string, inside = machine) => add(inside, Object.assign(document.createElement("div"), { className: name, ariaHidden: "true" }));

  // One that has nothing to say yet waits until the machine has arrived, and so does any where the keys change first.
  for (const strip of strips) if (starts || strip.hidden) set(strip, { transition: "none", display: "none" });

  // Everything is measured before anything moves. Of a machine that is taller than the window only the part in view counts.
  const units = both && !starts ? unitsOf(screen).map((part) => ({ part, high: part.offsetHeight, at: rect(part) })) : [];
  const end = { machine: rect(machine), screen: rect(screen), logo: logoAt(logo), tail: tail.map(rect), sign: rect(sign), box: box && rect(box), pill: pill && rect(pill), words: words && rect(words), hangs: hangs && rect(hangs), tile: tile && { ...tile, at: rect(tile.sprite) }, board: board && rect(board), beside: beside && rect(beside), row: box && rect(box.querySelector("ul")!) };
  const controls = picture ? controlsOf(screen) : [];
  const foot = innerHeight + PAST;
  const start = { ...from.machine, y: both ? from.machine.y : Math.max(from.machine.y, -PAST) };
  start.height = Math.max(Math.min(from.machine.y + from.machine.height, foot) - start.y, 80);
  const rest = end.machine.height;
  const last = { ...end.machine, height: Math.max(Math.min(rest, foot - end.machine.y), 80) };

  // Where one dark screen becomes the other, the keys under it have to be out of the way before it grows, and the new ones wait until it has shrunk.
  // And a machine that goes up is there before its sign comes down, or that would lie over the new screen.
  const foots = [[from.machine, from.screen.at], [end.machine, end.screen]].map(([machine, screen]) => screen.y + screen.height - machine.y);
  const [lower, higher] = [foots[1] - foots[0], start.y - last.y];
  const goesFirst = both ? lower < -12 : higher > 12;
  const way = starts ? within(0.05, 0.05 + SWAP / SAME) /* as this page's own keys change places */ : goesFirst ? within(0, both ? 0.7 : 0.8) : both && lower > 12 ? within(0.3, 1) : within(0, 1);
  const body = (at: number): Rect => between(start, last, way(at));
  /** How far the machine is from its place. */
  const off = (at: number) => ({ x: body(at).x - last.x, y: body(at).y - last.y });

  // The body. Its margin makes up for the height, so that nothing else on the page moves with it. Where this page's own keys change next, their height comes on top.
  const [below, pads] = [getComputedStyle(machine).marginBottom, getComputedStyle(machine).paddingBottom].map(parseFloat);
  const [resizes, widens] = [Math.abs(start.height - rest) > 0.5, Math.abs(start.width - last.width) > 0.5];
  film(machine, (at) => ({
    left: px(off(at).x),
    top: px(off(at).y),
    ...(resizes && (starts ? { paddingBottom: px(Math.max(pads + body(at).height - last.height, 0)) } : { height: px(body(at).height) })),
    ...(resizes && { marginBottom: px(below + (starts ? last.height : rest) - body(at).height) }),
    ...(widens && { width: px(body(at).width) }),
  }));
  loose(logo);
  const [tilts, tilted] = [end.logo.tilt, from.logo.tilt].map((one) => parseFloat(one) || 0);
  film(logo, (at) => ({
    left: px((from.logo.x - end.logo.x) * (1 - way(at))),
    top: px((from.logo.y - from.machine.y + start.y - end.logo.y) * (1 - way(at))),
    scale: String(mix(from.logo.wide / end.logo.wide, 1, way(at))),
    rotate: `${mix(tilted, tilts, way(at))}deg`,
  }));

  /** What was on the last machine. */
  const old = layer(styles.old);
  old.dataset.old = ""; // for scripts/ways.ts
  const place = ({ copy, at }: Part, inside: HTMLElement, left: number, top: number) => {
    Object.assign(copy.style, { position: "absolute", boxSizing: "border-box", margin: "0", left: px(at.x - left), top: px(at.y - top), right: "auto", bottom: "auto", width: px(at.width), height: px(at.height) });
    add(inside, copy);
    copy.getAnimations({ subtree: true }).forEach((one) => one.effect?.getComputedTiming().endTime !== Infinity && one.finish());
    return { left: at.x - left, top: at.y - top };
  };
  const onMachine = (part: Part) => place(part, old, start.x + line, start.y + line);
  /** Cuts a dark screen that stands there at the machine's inner edge, with round corners all the way. */
  const cut = (at: number, { x, y, width, height }: Rect) => {
    const now = body(at);
    const edge = line + CLEAR;
    const over = [now.y + edge - y, x + width - now.x - now.width + edge, y + height - now.y - now.height + edge, now.x + edge - x];
    return `inset(${over.map((by) => px(Math.max(by, 0))).join(" ")} round ${ROUND}px)`;
  };

  // Sideways everything goes as far as both machines are wide, the old parts first. So they are out of the way of the new ones, which come right after them.
  const far = Math.max(start.x + start.width, last.x + last.width) - Math.min(start.x, last.x);
  const side = depth(path) < depth(from.path) ? 1 : -1;
  // A page of text comes up from below and goes there again. One that follows another pushes that up.
  const text = "text" in screen.dataset;
  const wasText = "text" in from.screen.node.dataset;
  const [goesBy, comesFrom] = both ? [lower > 12 ? 0.32 : 0.38, goesFirst ? 0.58 : 0.42] : [text ? 0.4 : 0.6 /* or the text comes up over the keys */, goesFirst ? 0.2 /* the old title is as wide as the machine */ : 0.12];

  /** An old part leaves on one axis as seen in the window, whatever its machine does. */
  const goes = (part: Part, i: number) => {
    onMachine(part);
    const { x, y } = part.at;
    const down = part.node !== from.screen.node || !wasText ? 0 : text ? -innerHeight : foot - Math.max(y, start.y);
    // The new text pushes this one up, so it ends where that begins, with no line of it cut through.
    if (down < 0)
      for (const one of part.copy.querySelectorAll<HTMLElement>(":is(p, li, h2, h3)")) {
        const { y: top, height } = rect(one);
        if (top + height > end.screen.y + innerHeight - PAST / 2) one.style.visibility = "hidden";
      }
    const out = down ? within(0, text ? 1 : 0.5) : within(0.04 * i, goesBy + 0.04 * i);
    const round = part.node.matches(`.${styles.screen}`);
    film(part.copy, (at) => {
      const now = { ...part.at, x: x + (down ? 0 : side * far * out(at)), y: y + down * out(at) };
      return {
        left: px(now.x - body(at).x - line),
        top: px(now.y - body(at).y - line),
        ...(round && { clipPath: cut(at, now) }),
        ...(down < 0 && { clipPath: `inset(${px(Math.max(y - now.y, 0))} 0 0)` }), // it goes under the title
      };
    });
  };
  /** A new part comes to where it stands. `rides` is how far the layout has it from there meanwhile. */
  const comes = (part: HTMLElement, stands: Rect, i: number, rides = off) => {
    const base = loose(part);
    const rises = text && part === screen;
    const on = rises ? within(wasText ? 0 : 0.2, 1) : wasText ? within(0.28 + 0.04 * i, 0.88 + 0.04 * i) : within(comesFrom + 0.04 * i, Math.min(comesFrom + goesBy + 0.04 * i, 1));
    const round = part.matches(`.${styles.screen}`);
    film(part, (at) => {
      const [x, y] = rises ? [0, innerHeight * (1 - on(at))] : [-side * far * (1 - on(at)), 0];
      return { left: px(x - rides(at).x), top: px(base + y - rides(at).y), width: px(stands.width), height: px(stands.height), boxSizing: "border-box", ...(round && { clipPath: cut(at, { ...stands, x: stands.x + x, y: stands.y + y }) }) };
    });
  };

  // One sign turns to the other by itself (sign.ts). Where a title or nothing stands in for one of the two, the old one goes up behind the machine's edge, and the new one comes down from there.
  const shows = getComputedStyle(sign).visibility !== "hidden" || !!machine.querySelector(`:scope > .${styles.block}`); // which hides it as it turns
  const turns = shows && [from.sign?.node, sign].every((one) => one?.matches(`.${styles.sign}`));
  const withScreen = both && !turns; // a phone's finished screen has no sign and stands higher
  if (from.sign && !turns) {
    const { copy, at: stood } = from.sign;
    const { top } = onMachine(from.sign);
    Object.assign(copy.style, { width: "auto", right: px(from.machine.x + from.machine.width - line - stood.x - stood.width) }); // as wide as the machine allows
    const out = withScreen ? way : within(0, 0.4);
    film(copy, (at) => ({ top: px(top - out(at) * (top + stood.height - CLEAR)) }));
  }
  if (shows && !turns) {
    const base = loose(sign);
    const on = withScreen ? way : within(goesFirst ? 0.6 : 0.45, 1);
    const up = end.sign.y + end.sign.height - last.y - line - CLEAR;
    film(sign, (at) => ({ top: px(base - up * (1 - on(at))) }));
  }

  // The dark screen that stays goes from the old one's place and height to its own.
  const margin = parseFloat(getComputedStyle(screen).marginTop);
  const rises = both ? from.screen.at.y - from.machine.y - (end.screen.y - end.machine.y) : 0;
  const shrinksBy = both ? from.screen.at.height - end.screen.height : 0;
  const onScreen = (at: number) => ({ x: off(at).x, y: off(at).y + rises * (1 - way(at)) });
  const underScreen = (at: number) => ({ x: off(at).x, y: onScreen(at).y + shrinksBy * (1 - way(at)) });
  if (!both) comes(screen, end.screen, 0);
  else if (Math.abs(rises) > 0.5 || Math.abs(shrinksBy) > 0.5) film(screen, (at) => ({ height: px(end.screen.height + shrinksBy * (1 - way(at))), boxSizing: "border-box", marginTop: px(margin + rises * (1 - way(at))) }));

  const saying = (parts: HTMLElement[]) => parts.map((one) => one.textContent).join();
  machine.dataset.moves = "";
  if (!starts) {
    from.tail.forEach((part, i) => goes(part, i + (both ? 0 : 1)));
    tail.forEach((part, i) => comes(part, end.tail[i], i + (both ? 0 : 1), both ? underScreen : off));
  } else if (saying(from.tail.map(({ node }) => node)) !== saying(tail)) {
    // The keys of the last page go out as this page's own would, which wait under them (swap.tsx).
    machine.dataset.moves = "keys";
    for (const part of from.tail) {
      const { left } = onMachine(part);
      own(part.copy, { left: [px(left), px(left + side * (part.at.width + 24))] }, { duration: SWAP, easing: "cubic-bezier(0.45, 0, 0.2, 1)", fill: "forwards" });
    }
  }
  from.late.forEach((part) => goes(part, 0));

  /** What only waits for the picture to be drawn. */
  let show = () => {};
  let opens = within(0.3, 0.85);
  if (!both) goes(from.screen, 0);
  else {
    const { copy, at: stood } = from.screen;
    const { top } = onMachine(from.screen);
    Object.assign(copy.style, { background: "none", borderColor: "transparent" }); // the new one is under it
    const spots = unitsOf(copy);
    if (starts) {
      // Only a chosen photo is something that this page hasn't got. It flips away together with the page's own first tile.
      spots.filter((part) => !part.querySelector("[data-photo]") || screen.querySelector("[data-photo]")).forEach((part) => (part.style.display = "none"));
      copy.querySelectorAll<HTMLElement>(`.${styles.offer}`).forEach((part) => (part.style.display = "none"));
      const photo = spots.find((part) => part.style.display !== "none");
      if (photo) {
        own(photo, FLIPS_AWAY, { duration: LOOK.tileFlip, easing: AWAY, fill: "forwards" });
        screen.querySelector<HTMLElement>("button[data-flips]")!.style.opacity = "0"; // or it flips behind the photo. The page of packs never shows it again
      }
    } else {
      film(copy, (at) => ({ top: px(top - rises * way(at)), clipPath: `inset(0 0 ${px(Math.max(shrinksBy * way(at), 0))})` }));
      // Each new part comes as soon as its own spot is free.
      const [flip, gap] = [LOOK.flip, LOOK.flipGap].map((one) => (one * LOOK.back) / 100);
      const turns = inTurn(spots.map(rect));
      spots.forEach((part, i) => {
        const turned = part.style.transform;
        own(part, turned && turned !== "none" ? [{ transform: turned }, ...FLIPS_AWAY.slice(1)] : FLIPS_AWAY, { duration: flip, delay: turns[i] * gap, easing: AWAY, fill: "both" });
      });
      const canvas = copy.querySelector<HTMLCanvasElement>("canvas[role=img]");
      if (canvas) {
        copy.querySelector("[data-scene]")?.remove();
        canvas.style.visibility = "";
        if (returns && from.picture) drawPicture(canvas, { ...from.picture, stickers: from.picture.stickers.filter(({ key }) => key) }, { width: canvas.width, height: canvas.height });
        const [open, out] = [flies && returns ? flies.open : 1, within(0, 0.4)];
        film(canvas, (at) => ({ clipPath: slit(open * (1 - out(at))) }));
      }
      controlsOf(copy).forEach(({ part, side }, i) => {
        part.style.position = "relative";
        const out = within(0.02 * i, 0.36 + 0.02 * i);
        film(part, (at) => ({ left: px(side * stood.width * out(at)), top: px(rises * way(at) - body(at).y + start.y) }));
      });
      copy.querySelectorAll<HTMLElement>(`.${output.arrow}, .${output.reset}:not([data-gone]), .${output.colors}:not([data-gone])`).forEach((part) => own(part, SHRINK, { ...shrinks, fill: "forwards" }));

      const taken = spots.map((part, i) => ({ at: rect(part), until: flip + turns[i] * gap }));
      const news = inTurn(units.map(({ at }) => at));
      units.forEach(({ part, high, at }, i) => {
        part.style.animation = "none"; // its own way in. It would play again if this were taken back
        set(part, { height: px(high), "box-sizing": "border-box", "align-self": "start" }); // the screen's height is on its way
        const free = canvas ? time * 0.4 : Math.max(0, ...taken.filter((old) => old.at.x < at.x + at.width && old.at.x + old.at.width > at.x).map(({ until }) => until));
        own(part, FLIPS_IN, { duration: flip, delay: Math.max(free, (canvas ? free : flip) + news[i] * gap), easing: BACK, fill: "backwards" });
      });
      if (picture) {
        // The scene opens when the last tile has gone from there.
        opens = within(Math.max(0.3, spots.length ? (flip + (spots.length - 1) * gap) / time : 0), 0.85);
        controls.forEach(({ part, side }, i) => {
          loose(part);
          const on = within(0.4 + 0.04 * i, 0.8 + 0.04 * i);
          film(part, (at) => ({ left: px(side * end.screen.width * (1 - on(at))), top: px(-onScreen(at).y) }));
        });
        screen.querySelectorAll<HTMLElement>(`.${output.arrow}`).forEach((part) => own(part, GROW, { ...grows, delay: time * 0.85 }));
        // The picture opens without its sprite, which is on its way there.
        set(picture, { visibility: "hidden" });
        const scene = picture.cloneNode() as HTMLCanvasElement;
        scene.removeAttribute("role");
        scene.style.visibility = "";
        scene.ariaHidden = "true";
        scene.dataset.scene = "";
        picture.after(scene);
        undo.push(() => scene.remove());
        film(scene, (at) => ({ clipPath: slit(opens(at)) }));
        show = () => {
          const { width, height } = picture;
          const shown = pictureOn(picture);
          if (shown) drawPicture(scene, arrives ? { ...shown, stickers: shown.stickers.filter(({ key }) => key) } : shown, { width, height });
        };
      }
    }
  }
  layer(styles.rim).dataset.rim = ""; // what is on the machine passes under this, so that its outer edge stays clear and the corners stay round

  // A pill beside a title stands where the left screw would be.
  const screwless = [from.pill && from.sign?.node, pill && sign].map((one) => !!one && one.matches(`.${styles.title}`));
  if (screwless[1]) own(machine, screwless[0] ? { scale: [0, 0] } : SHRINK, { ...shrinks, fill: "forwards", pseudoElement: "::before" });
  else if (screwless[0]) own(machine, GROW, { ...grows, pseudoElement: "::before" });
  if (plain) own(machine, from.plain ? { scale: [0, 0] } : SHRINK, { ...shrinks, fill: "forwards", pseudoElement: "::after" });
  else if (from.plain) own(machine, GROW, { ...grows, pseudoElement: "::after" });
  if (pill && !from.pill) {
    // On a phone the sign goes up over the pill's place as the finished screen comes. The pill waits until the sign's lower edge has passed there.
    const low = from.sign && withScreen ? from.sign.at.y + from.sign.at.height - start.y - line : 0;
    const passed = (low - (end.pill!.y - last.y - line)) / (low - CLEAR);
    const free = low ? Array.from({ length: steps }, (_, i) => i / steps).find((at) => way(at) >= passed) ?? 1 : 0;
    own(pill, GROW, { ...grows, delay: Math.max(1 / 2, free) * time });
  }
  if (from.pill && !pill) {
    place(from.pill, machine, from.machine.x + line, from.machine.y + line);
    own(from.pill.copy, SHRINK, { ...shrinks, fill: "forwards" });
  }
  // From the one corner to the other, on a machine that is on its own way.
  if (pill && from.pill) {
    const [x, y] = [from.pill.at.x - from.machine.x - end.pill!.x + end.machine.x, from.pill.at.y - from.machine.y - end.pill!.y + end.machine.y];
    const { marginLeft, marginTop } = getComputedStyle(pill);
    if (Math.hypot(x, y) > 0.5) film(pill, (at) => ({ marginLeft: px(parseFloat(marginLeft) + x * (1 - way(at))), marginTop: px(parseFloat(marginTop) + y * (1 - way(at))) }));
    if (pill.textContent !== from.pill.copy.textContent) reword(pill, from.pill.at.width);
  }

  const page = rect(stage.offsetParent!);
  // What hangs over the machine's upper edge can't be cut off with the rest, so a copy of it goes there beside the machine.
  const hang = (part: Part, on: boolean) => {
    const { left, top } = place(part, stage, page.x, page.y);
    part.copy.style.zIndex = "3";
    const from = on ? last : start;
    film(part.copy, (at) => ({ left: px(left + body(at).x - from.x), top: px(top + body(at).y - from.y) }));
    own(part.copy, FLIP, { duration: time * (on ? 0.5 : 0.35), delay: on ? time * 0.5 : 0, direction: on ? "normal" : "reverse", easing: "ease-in-out", fill: "both" });
  };
  if (from.hangs) hang(from.hangs, false);
  if (hangs) {
    hang({ node: hangs, copy: copyOf(hangs), at: end.hangs! }, true);
    set(hangs, { opacity: "0" }); // a press still finds it
  }

  /*
   * A page with two machines. The second one comes out sideways from behind the first, as tall as that is at each moment, so that one machine becomes two.
   * Where it stands under the first it comes up from below the window instead. The sign over both is as wide as they are together at each moment, and comes
   * up from behind their upper edge. They go back in the same ways. `home` is where the first machine stands on their page and `away` where it does on the other one.
   */
  const pair = (sign: { part: HTMLElement; at: Rect } | null, second: { part: HTMLElement; at: Rect } | null, home: Rect, away: Rect, here: Way, comes: boolean) => {
    // Each with all that is on it: the first machine over the second, and that over the sign.
    set(machine, { "z-index": "1" });
    for (const one of [sign, second]) if (one) set(one.part, { "z-index": "0" });
    const placed = (part: HTMLElement) => [parseFloat(part.style.left) || 0, parseFloat(part.style.top) || 0]; // a copy has a place of its own
    const foots = [home, away].map((one) => one.y + one.height);
    const beneath = !!second && second.at.x < home.x + home.width - 1; // in the same column. Its height says nothing: of a page that is scrolled down, `home` is only the part in view
    /** From one side of the second machine to the other. */
    const across = ({ x, width }: Rect, at: number) => {
      const narrow = Math.min(away.width, width);
      const left = mix(away.x + away.width - narrow, x, here(at));
      return { left, width: mix(narrow, width, here(at)) };
    };
    if (second && beneath) {
      const { part, at: stands } = second;
      const [, top] = placed(part);
      const deep = Math.max(foot - (stands.y + foots[1] - foots[0]), 0);
      // Late in and early out, so that the box under the other machine has the place to itself.
      const there: Way = comes ? within(0.4, 1) : (at) => 1 - within(0, 0.6)(at);
      film(part, (at) => ({ top: px(top + body(at).y + body(at).height - foots[0] + deep * (1 - there(at))) }));
    } else if (second) {
      const { part, at: stands } = second;
      const [left, top] = placed(part);
      const below = parseFloat(getComputedStyle(part).marginBottom);
      // What is on it keeps its size and its place in the window while the machine around it gets lower or narrower.
      const inside = ([...part.children] as HTMLElement[]).map((one) => ({ one, at: rect(one) }));
      for (const { one, at } of inside) set(one, { position: "relative", top: px(stands.y - home.y), flex: "none", width: px(at.width), height: px(at.height), "box-sizing": "border-box" });
      set(part, { "box-sizing": "border-box" });
      part.dataset.moves = "";
      undo.push(() => delete part.dataset.moves);
      layer(styles.rim, part);
      film(part, (at) => {
        const now = across(stands, at);
        return { left: px(left + now.left - stands.x), top: px(top + body(at).y - stands.y), width: px(now.width), height: px(body(at).height), marginBottom: px(below + stands.height - body(at).height) };
      });
    }
    if (sign) {
      const { part, at: stands } = sign;
      const [left, top] = placed(part);
      film(part, (at) => {
        const [now, other] = [body(at), second && !beneath ? across(second.at, at) : undefined];
        const y = now.y - (home.y - stands.y) * here(at);
        const end = other ? Math.max(other.left + other.width, now.x + now.width) : now.x + now.width;
        // Cut off a little way behind the machines, whose corners are round.
        return { left: px(left + now.x - stands.x), top: px(top + y - stands.y), width: px(end - now.x), clipPath: `inset(${px(-PAST)} ${px(-PAST)} ${px(y + stands.height - now.y - ROUND)})` };
      });
    }
  };
  if (board || beside) pair(board && { part: board, at: end.board! }, beside && { part: beside, at: end.beside! }, last, start, way, true);
  if (from.board || from.beside) {
    const old = [from.board, from.beside].map((part) => {
      if (!part) return null;
      place(part, stage, page.x, page.y);
      return { part: part.copy, at: part.at };
    });
    pair(old[0], old[1], start, last, (at) => 1 - way(at), false);
  }

  // The box hangs from the machine's lower edge, as wide as the machine, and goes where that goes. A page of text pushes it out of the window like that, and lets it in again. On a page without it whose machine leaves it in view, it closes on the way.
  const hangBox = (part: HTMLElement, at0: Rect, gap: number) => {
    const [left, top] = [parseFloat(part.style.left) || 0, parseFloat(part.style.top) || 0]; // a copy has a place of its own
    film(part, (at) => ({ left: px(left + body(at).x - at0.x), top: px(top + body(at).y + body(at).height + gap - at0.y), width: px(body(at).width) }));
    if (!widens) return;
    // What is in it stays where it is in the window while the box gets wider or narrower.
    for (const one of part.querySelectorAll<HTMLElement>(":scope > :is(h2, p), :scope > ul > li")) {
      const { marginLeft, marginRight } = getComputedStyle(one);
      const [before, after] = [parseFloat(marginLeft), parseFloat(marginRight)];
      film(one, (at) => ({ marginLeft: px(before + at0.x - body(at).x), marginRight: px(after - at0.x + body(at).x) }));
    }
  };
  const inView = (machine: Rect) => machine.y + machine.height < innerHeight;
  const closing = time * 0.8; // and then the words on the grass come
  if (box) {
    hangBox(box, end.box!, end.box!.y - end.machine.y - end.machine.height);
    if (from.box) cover(box, from.box);
    else if (inView(start)) all.push(...closes(box, true, closing, time));
  } else if (from.box) {
    const { copy, at } = from.box;
    place(from.box, stage, page.x, page.y);
    copy.querySelector("ul")!.scrollLeft = scrolled;
    hangBox(copy, at, at.y - from.machine.y - from.machine.height);
    if (inView(last)) all.push(...closes(copy, false, closing, time));
  }

  // The words on the grass stand under all that. Those that change go up behind its lower edge and come down from there.
  const lowest = (one: Rect, box?: Rect | null) => (box ? box.y + box.height - one.y - one.height : 0);
  const [wasLow, isLow] = [lowest(from.machine, from.box?.at), lowest(end.machine, end.box)];
  const edge = (at: number) => body(at).y + body(at).height + SHADOW;
  const stay = !!words && !!from.words && !box === !from.box && words.textContent === from.words.node.textContent;
  if (words && end.words && stay) {
    loose(words);
    film(words, (at) => ({ top: px((from.words!.at.y - end.words!.y) * (1 - way(at))) }));
  } else {
    const tuck = (part: HTMLElement, base: number, stands: Rect, low: number, machine: Rect, out: Way) => {
      const up = stands.y + stands.height - machine.y - machine.height - SHADOW - low;
      film(part, (at) => {
        const y = stands.y + edge(at) - SHADOW - machine.y - machine.height - up * out(at);
        return { top: px(base + y - stands.y), clipPath: `inset(${px(Math.max(edge(at) + low + CUT - y, 0))} 0 0)` };
      });
    };
    if (from.words) {
      const { top } = place(from.words, stage, page.x, page.y);
      tuck(from.words.copy, top, from.words.at, wasLow, start, inView(last) ? within(0, 0.24) : () => 0);
    }
    if (words && end.words) tuck(words, loose(words), end.words, isLow, last, inView(start) ? (at) => 1 - within(0.78, 1)(at) : () => 0);
  }

  // The sprite on its way lies over all of it, and what it left or will be is out of sight.
  let land = () => {};
  const hide = (path: string) => from.box?.copy.querySelector<HTMLElement>(`a[href="${path}"] [data-sprite]`)?.style.setProperty("visibility", "hidden");
  if (from.flies && !flies) from.box?.copy.querySelector<HTMLElement>(`a[href="${from.flies.path}"] [data-sprite]`)?.style.removeProperty("visibility");
  const clock = () => Number(all[0].currentTime ?? 0) / time;
  const lift = () => {
    show();
    const shown = picture && pictureOn(picture);
    if (arrives && shown?.stickers.length) {
      const { image } = onPicture(shown, rect(picture));
      hide(path); // not before, because the picture can take a moment
      land = fly({ image, path, from: flies ? from.sprite!.at : onTile(image, leftTile!.at, leftTile!.columns), to: () => placeOn(shown, rect(picture)), time, clock, open: opens, row: flies ? undefined : from.row, back: false });
    } else if (returns) {
      const { sprite, at, columns } = end.tile!;
      set(sprite, { visibility: "hidden" });
      const to = onTile(from.sprite!.image, at, columns);
      land = fly({ path: from.path, image: from.sprite!.image, from: from.sprite!.at, to: () => to, time, clock, open: (now) => (flies?.open ?? 1) * (1 - within(0, 0.4)(now)), row: end.row!, back: true });
    }
  };

  let gone = false;
  let began: number | undefined;
  stop = () => {
    gone = true;
    under = undefined;
    all.forEach((one) => one.cancel());
    undo.reverse().forEach((one) => one());
    land();
    delete machine.dataset.moves;
    delete box?.dataset.shuts;
    stop = () => {};
  };
  const mine = stop;
  const now = () => Number(document.timeline.currentTime);
  const page0 = stage.closest("main")!;
  const stood = rect(page0);
  let hidden: HTMLElement | undefined;
  /** The page under a policy page stays mounted, so its styles are put back at the end. Any other has gone by the time that it's shown again. */
  let kept: string | null | undefined;
  let turned = 0;
  let ahead = true;
  /** How far the way is once it has been turned round, in milliseconds, and how fast it goes. */
  let [at, speed] = [-1, 1];
  // This page goes on showing the way, now the other way round and over the page that it leads to, which takes the presses.
  if (!starts && path !== from.path)
    under = {
      from: from.path,
      to: path,
      back: (instead) => {
        if (began === undefined) return mine();
        if (at < 0) at = now() - began;
        ahead = !ahead;
        if (hidden) hidden.style.opacity = "";
        if (!turned++ && page0.isConnected) kept = page0.getAttribute("style");
        // Back on the page that stayed, there is no other one to hide.
        hidden = instead === stage ? undefined : instead;
        if (hidden) hidden.style.opacity = "0";
        if (kept !== undefined) {
          putBack();
          if (hidden) {
            Object.assign(page0.style, { position: "relative", zIndex: "21", opacity: "1", pointerEvents: "none" }); // over the policy page (over.module.css), where it stands
            page0.dataset.back = ""; // for scripts/ways.ts
          }
        } else {
          const rows = [...page0.querySelectorAll("ul")].map((row) => [row, row.scrollLeft] as const);
          Object.assign(page0.style, { position: "fixed", zIndex: "1", margin: "0", left: px(stood.x), top: px(stood.y), width: px(stood.width), height: px(stood.height), minHeight: "0", pointerEvents: "none" });
          page0.inert = true;
          page0.ariaHidden = "true";
          instead.closest("main")!.after(page0);
          rows.forEach(([row, left]) => (row.scrollLeft = left || scrolled));
        }
        // The sign of a new page turns by itself, and so do some others. What runs or has run on a page that stayed is no part of the way.
        const others = kept !== undefined ? [] : page0.getAnimations({ subtree: true }).filter((one) => !(one instanceof CSSAnimation || one instanceof CSSTransition) && !all.includes(one));
        const run = [...all, ...others];
        run.forEach((one) => one.pause());
        // It slows down, stands and goes the other way, all within a moment. From here on each frame is set by hand: browsers show one that has ended for a moment as if it had never run, when it is played backwards.
        let [then, rate] = [now(), speed];
        const nth = turned;
        const turn = () => {
          if (gone || turned !== nth) return;
          const passed = now() - then;
          then += passed;
          speed = Math.min(Math.max(rate + ((ahead ? 2 : -2) * passed) / TURNS, -1), 1);
          at += ((rate + speed) / 2) * passed;
          rate = speed;
          if (at <= 0 || (at >= time && ahead)) return mine();
          run.forEach((one) => (one.currentTime = at));
          requestAnimationFrame(turn);
        };
        turn();
        under = { from: under!.to, to: under!.from, back: under!.back };
      },
    };
  const putBack = () => {
    if (kept === null) page0.removeAttribute("style");
    else if (kept !== undefined) page0.setAttribute("style", kept);
    delete page0.dataset.back;
  };
  undo.push(() => {
    if (kept !== undefined) putBack();
    else if (turned) page0.remove();
    if (!hidden) return;
    hidden.style.opacity = "";
    hidden.getAnimations({ subtree: true }).forEach((one) => one.effect?.getComputedTiming().endTime !== Infinity && one.finish()); // its sign turned unseen
  });
  const go = () => {
    lift();
    began = now();
    // Safari starts each a little later than the one before.
    all.forEach((one) => (one.startTime = began!));
    Promise.all(all.map((one) => one.finished)).then(mine, () => {});
  };
  if (!both || !picture || pictureOn(picture)?.behind) return go();
  // The last page stays in view until the picture is there.
  all.forEach((one) => one.pause());
  const until = performance.now() + WAITS;
  const wait = () => {
    if (gone) return;
    if (pictureOn(picture)?.behind || performance.now() > until) go();
    else requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}
