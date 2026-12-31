import { LOOK } from "@/lib/look";
import { wasShown } from "../over";
import type { Coins } from "./buy";
import styles from "./machine.module.css";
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
type Left = { stage: HTMLElement; path: string; machine: Rect; screen: Part; dark: boolean; sign?: Part; tail: Part[]; pill?: Part; box?: Part & { scrolled: number }; logo: Logo };
type Logo = { x: number; y: number; wide: number; tilt: string };

/** The machines on the page, the one in view last: a policy page's lies over the one below. */
const standing: Standing[] = [];
/** The machine that was in view until this commit. */
let last: Left | undefined;
const inView = () => standing.findLast(({ stage }) => stage.isConnected);
let asked = false;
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
    const { transform, translate, scale, opacity, visibility, clipPath, height, paddingBlock } = getComputedStyle(from[at]);
    Object.assign(to[at].style, { transform, translate, scale, opacity, visibility, clipPath, height, paddingBlock, animation: "none", transition: "none" });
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
    box: next?.matches("section") && !next.ariaHidden ? next : null, // not the copy of one that still closes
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
    box: box ? { ...part(box), scrolled: box.querySelector("ul")!.scrollLeft } : undefined,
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

/** The machine's border, and how far past the window's edge a machine that is taller counts. */
const [BORDER, PAST] = [5, 48];
/** How tall the box is once it is closed: its border, and it is gone by then. */
const SHUT = 12;
const px = (value: number) => `${value}px`;

/** The machine on `stage` takes over from the one that was there. */
function take(from: Left, stage: HTMLElement) {
  const { machine, screen, sign, tail, pill, box, logo } = partsOf(stage);
  const starts = "starts" in screen.dataset;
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
    translate: [`${x}px ${y}px`, "0px 0px"],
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
    place(part, old, from.machine.x + BORDER, start.y + BORDER);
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
  // Nothing new shows past the body while that is still lower. A clip-path animation ran ahead of the body's height in Chrome, so each frame sets it.
  const hidden = start.height < rest ? [...(both ? [] : [{ part: screen, foot: end.screen }]), ...tail.map((part, i) => ({ part, foot: end.tail[i] }))].map(({ part, foot }) => ({ part, foot: foot.y + foot.height - end.machine.y })) : [];
  let next = 0;
  const cut = () => {
    const tall = machine.offsetHeight;
    for (const { part, foot } of hidden) part.style.clipPath = `inset(-30px -30px ${Math.max(foot - tall + BORDER, tall < rest ? 0 : -30)}px)`;
    next = requestAnimationFrame(cut);
  };

  if (pill && !from.pill) move(pill, GROW, { ...grows, delay: time / 2 });
  if (from.pill && !pill) {
    place(from.pill, machine, from.machine.x + BORDER, from.machine.y + BORDER);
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

  // The box has a way of its own, the same to every page: what is in it slides out, and then it closes where it stands. It opens the other way round. A machine that is still on its way goes over it.
  const closes = (part: HTMLElement, tall: number, comesIn: boolean) => {
    const { marginTop, marginBottom, paddingTop, paddingBottom } = getComputedStyle(part);
    const half = (tall - SHUT) / 2;
    const open = { height: px(tall), marginTop, marginBottom, paddingTop, paddingBottom, zIndex: -1 };
    const shut = { height: px(SHUT), marginTop: px(parseFloat(marginTop) + half), marginBottom: px(parseFloat(marginBottom) + half), paddingTop: "0px", paddingBottom: "0px", zIndex: -1 };
    const [inside, body] = [time * 0.4, time * 0.6];
    const way: KeyframeAnimationOptions = { fill: "both", direction: comesIn ? "reverse" : "normal" };
    for (const one of part.children) move(one as HTMLElement, [{ opacity: getComputedStyle(one).opacity, translate: "0px 0px" }, { opacity: 0, translate: "0px 16px" }], { ...way, duration: inside, delay: comesIn ? body : 0, easing: "ease-in" });
    move(part, [open, shut], { ...way, duration: body, delay: comesIn ? 0 : inside, easing: how.easing });
    move(part, { opacity: [1, 1, 0], offset: [0, 0.7, 1] }, { ...way, duration: body, delay: comesIn ? 0 : inside });
  };
  if (box && !from.box) closes(box, end.box!.height, true);
  if (from.box && !box) {
    const { copy, at, scrolled } = from.box;
    const page = rect(stage.offsetParent!);
    place(from.box, stage, page.x, page.y);
    copy.querySelector("ul")!.scrollLeft = scrolled;
    added.push(copy);
    closes(copy, at.height, false);
  }
  if (hidden.length) cut();

  stop = () => {
    all.forEach((one) => one.cancel());
    added.forEach((one) => one.remove());
    cancelAnimationFrame(next);
    hidden.forEach(({ part }) => (part.style.clipPath = ""));
    stop = () => {};
  };
  const mine = stop;
  Promise.all(all.map((one) => one.finished)).then(mine, () => {});
}
