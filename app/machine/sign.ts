import styles from "./machine.module.css";
import { boxIn, restOf } from "./reshape";

/** How long the sign takes to turn over, and to grow together with the screen or come off it, in milliseconds. */
const [TURN, JOINT] = [850, 260];

/** A little back first, then over with a slap, which makes it bounce twice. */
const ROLL = [
  { at: 0, degrees: 0, easing: "cubic-bezier(0.3, 0, 0.5, 1)" },
  { at: 0.2, degrees: 8, easing: "cubic-bezier(0.6, 0, 0.95, 0.6)" },
  { at: 0.62, degrees: -90, easing: "cubic-bezier(0.1, 0.6, 0.4, 1)" },
  { at: 0.74, degrees: -80, easing: "cubic-bezier(0.6, 0, 0.9, 0.5)" },
  { at: 0.86, degrees: -90, easing: "cubic-bezier(0.1, 0.6, 0.4, 1)" },
  { at: 0.93, degrees: -87, easing: "cubic-bezier(0.6, 0, 0.9, 0.5)" },
  { at: 1, degrees: -90 },
];

/** Turns the sign over: a block as deep as the sign is high rolls down by a quarter, with what it said on its front and what it says now on its top. Without one of them that side is blank. */
export function turn(sign: HTMLElement, from?: HTMLElement, to?: HTMLElement, delay = 0): Animation {
  const how = { duration: TURN, delay };
  const deep = sign.offsetHeight / 2;
  const machine = sign.parentElement!;
  machine.querySelector(`:scope > .${styles.block}`)?.remove(); // one that still turns
  const block = document.createElement("div");
  block.className = styles.block;
  block.ariaHidden = "true";
  Object.assign(block.style, { left: `${sign.offsetLeft}px`, top: `${sign.offsetTop}px`, width: `${sign.offsetWidth}px`, height: `${sign.offsetHeight}px` });
  const face = (degrees: number, says?: HTMLElement) => {
    const one = sign.cloneNode() as HTMLElement;
    one.style.transform = `rotateX(${degrees}deg) translateZ(${deep}px)`;
    one.toggleAttribute("data-blank", !says);
    if (says) one.append(says.cloneNode(true));
    block.append(one);
    return one;
  };
  const [front, top] = [face(0, from), face(90, to)];
  face(-90).style.background = "var(--m-rim)"; // seen for a moment as it goes back
  machine.append(block);

  const roll = block.animate(ROLL.map(({ at, degrees, easing }) => ({ offset: at, easing, visibility: "visible", transform: `perspective(600px) translateZ(${-deep}px) rotateX(${degrees}deg)` })), how);
  // The light comes from the front.
  front.animate({ filter: ["brightness(1)", "brightness(1)", "brightness(0.3)", "brightness(0.3)"], offset: [0, 0.2, 0.62, 1] }, how);
  top.animate({ filter: ["brightness(0.3)", "brightness(0.3)", "brightness(1)", "brightness(1)"], offset: [0, 0.2, 0.62, 1] }, how);
  sign.animate({ visibility: ["hidden", "hidden"] }, how);
  roll.onfinish = roll.oncancel = () => block.remove();
  return roll;
}

/** The sign's round corners and the screen's, the space between the two, and how thick their lines are. */
const [ROUND, WIDE_ROUND, SPACE, LINE] = [12, 18, 12, 4];
/** How deep the space beside the neck is when it starts to get flat, and how far a curve's handles reach for a quarter of a circle. */
const [DENT, BEND] = [34, 0.5523];
const mix = (from: number, to: number, part: number) => from + (to - from) * part;
const smooth = (part: number) => part * part * (3 - 2 * part);
const within = (part: number) => Math.min(1, Math.max(0, part));

/**
 * On a phone the finished screen has no sign, so it goes into the screen's box and comes back out of it. Meanwhile this draws both as one shape with one outline, over them.
 * `one` is how far they are one: at 0 the sign stands on its own. Then a neck with round sides grows between them from the middle outwards, and the sign gets as wide as the screen. At 1 they are one box.
 * The space on either side of the neck is cut out of that box, and the machine shows through it.
 */
function blob(sign: HTMLElement) {
  const machine = sign.parentElement!;
  const screen = machine.querySelector<HTMLElement>("[data-screen]")!;
  const [wide, inset] = [screen.offsetWidth, sign.offsetLeft - screen.offsetLeft];
  const box = document.createElement("div");
  box.className = styles.blob;
  box.ariaHidden = "true";
  box.style.left = `${screen.offsetLeft}px`;
  const id = `blob-${Math.random().toString(36).slice(2)}`;
  box.innerHTML = `<svg width="${wide}" height="1"><linearGradient id="${id}-color" gradientUnits="userSpaceOnUse" x1="0" x2="0"><stop/><stop offset="1"/></linearGradient><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${wide}" height="400"><rect width="${wide}" height="400" fill="#fff"/><path/><path/></mask><g mask="url(#${id})"><path fill-rule="evenodd"/><path fill-rule="evenodd"/><path/><path/></g></svg>`;
  const [cutLeft, cutRight, fill, rim, lineLeft, lineRight] = box.querySelectorAll("path");
  fill.style.fill = `url(#${id}-color)`;
  const color = box.querySelector("linearGradient")!;
  const [signColor, screenColor] = box.querySelectorAll("stop");
  screenColor.style.stopColor = "var(--m-screen)";
  rim.style.fill = "var(--m-rim)";
  for (const line of [lineLeft, lineRight]) line.style.cssText = `fill:none;stroke:var(--m-rim);stroke-width:${LINE * 2}`; // the outer half is cut away
  machine.append(box);

  /** A box with round upper corners, open below. */
  const arch = (by: number, top: number, round: number, end: number) => `M${by} ${end}V${top + round}A${round} ${round} 0 0 1 ${by + round} ${top}H${wide - by - round}A${round} ${round} 0 0 1 ${wide - by} ${top + round}V${end}Z`;

  function draw(top: number, screenTop: number, one: number) {
    const end = screenTop + WIDE_ROUND;
    const inner = arch(LINE, screenTop + LINE, WIDE_ROUND - LINE, end); // what is on the screen stays in view
    fill.setAttribute("d", arch(0, top, WIDE_ROUND, end) + inner);
    rim.setAttribute("d", arch(0, top, WIDE_ROUND, end) + arch(LINE, top + LINE, WIDE_ROUND - LINE, end));
    // The sign gets its own color as it comes off, and the neck goes from the one color to the other.
    signColor.style.stopColor = `color-mix(in srgb, var(--m-screen) ${one * 100}%, var(--m-sign))`;
    color.setAttribute("y1", String(top + sign.offsetHeight - LINE));
    color.setAttribute("y2", String(Math.max(top + sign.offsetHeight, screenTop) + LINE));
    const parts = [cutLeft, cutRight, lineLeft, lineRight];
    if (one >= 1) return parts.forEach((part) => part.removeAttribute("d"));

    const low = top + sign.offsetHeight;
    const gap = Math.max(0, screenTop - low);
    const by = inset * (1 - smooth(one));
    const round = mix(ROUND, WIDE_ROUND, one);
    const deep = mix(wide / 2 + gap, 0, one); // how far the space reaches in from the side
    const [half, middle] = [gap / 2, low + gap / 2];
    const tip = Math.max(deep, DENT);
    const straight = (from: number, to: number, y: number) => [1, 2, 3].map((third) => [mix(from, to, third / 3), y]);
    // Down along its edge: round the sign's lower corner, in to the tip, back out, and round the screen's upper corner. Each three points are a curve.
    const space = [
      [by, low - ROUND],
      ...[[by, low - ROUND * (1 - BEND)], [by + ROUND * (1 - BEND), low], [by + ROUND, low]],
      ...straight(by + ROUND, tip - half, low),
      ...[[tip - half * (1 - BEND), low], [tip, middle - half * BEND], [tip, middle]],
      ...[[tip, middle + half * BEND], [tip - half * (1 - BEND), screenTop], [tip - half, screenTop]],
      ...straight(tip - half, WIDE_ROUND, screenTop),
      ...[[WIDE_ROUND * (1 - BEND), screenTop], [0, screenTop + WIDE_ROUND * (1 - BEND)], [0, end]],
    ];
    // At last it is only a dent, whose points move apart to a straight line.
    const left = smooth(within(deep / DENT));
    const edge = space.map(([x, y], i) => [mix(mix(by, 0, i / (space.length - 1)), x, left), mix(mix(low - ROUND, end, i / (space.length - 1)), y, left)]);
    [1, -1].forEach((side, i) => {
      const at = (x: number, y: number) => `${side > 0 ? x : wide - x} ${y}`;
      const outline = `M${at(by + round, top)}A${round} ${round} 0 0 ${side > 0 ? 0 : 1} ${at(by, top + round)}L${at(edge[0][0], edge[0][1])}C${edge.slice(1).map(([x, y]) => at(x, y)).join(" ")}`;
      parts[i].setAttribute("d", `${outline}L${at(-20, end)}L${at(-20, top - 20)}L${at(by + round + 2, top - 20)}L${at(by + round + 2, top)}Z`);
      parts[i + 2].setAttribute("d", outline);
    });
  }
  return { box, draw, screenTop: () => boxIn(screen, machine).y - machine.clientTop };
}

/** Calls it now and in every frame with the time since then, until that is over or it is stopped. */
function play(time: number, frame: (now: number) => void, done?: () => void) {
  const start = performance.now();
  let next = 0;
  const step = () => {
    const now = performance.now() - start;
    if (now >= time) return done?.();
    frame(now);
    next = requestAnimationFrame(step);
  };
  step();
  return () => cancelAnimationFrame(next);
}

/** The sign says nothing. */
const blank = (sign: HTMLElement, how: KeyframeAnimationOptions) => [
  sign.animate({ opacity: [0, 0] }, { ...how, pseudoElement: "::after" }),
  sign.firstElementChild!.animate({ opacity: [0, 0] }, how),
];
const hide = (sign: HTMLElement, how: KeyframeAnimationOptions) => sign.animate({ visibility: ["hidden", "hidden"] }, how);

/** The sign turns to its blank side and grows together with the screen, so that both are done after `time`. Gives a way to undo it. */
export function fuse(sign: HTMLElement, time: number) {
  const joins = time - JOINT;
  const { box, draw, screenTop } = blob(sign);
  box.hidden = true;
  const moves = [turn(sign, sign.firstElementChild as HTMLElement, undefined, joins - TURN), ...blank(sign, { duration: TURN, delay: joins - TURN, fill: "forwards" })];
  const show = (now: number) => {
    if (now < joins) return;
    if (box.hidden) moves.push(hide(sign, { duration: 1, fill: "forwards" }));
    box.hidden = false;
    draw(sign.offsetTop, screenTop(), smooth(within((now - joins) / JOINT)));
  };
  const stop = play(time, show, () => show(time));
  return () => {
    stop();
    moves.forEach((move) => move.cancel());
    box.remove();
  };
}

/** The one box gets lower from above, as the finished screen moves up in `time`. */
export function sink(sign: HTMLElement, time: number) {
  const { box, draw, screenTop } = blob(sign);
  const top = sign.offsetTop;
  const start = top + sign.offsetHeight + SPACE;
  const end = restOf(sign.parentElement!.querySelector<HTMLElement>("[data-screen]")!).y;
  play(time, () => draw(mix(top, end, within((start - screenTop()) / (start - end))), screenTop(), 1), () => box.remove());
}

/** The screen's box gets higher, as the screen moves down by `room` in `time`. Then the sign comes off it. Its words come out of the screen with it: they stand where they do on the sign, and show as far as that is above the screen. */
export function emerge(sign: HTMLElement, room: number, time: number) {
  const { box, draw, screenTop } = blob(sign);
  const top = sign.offsetTop;
  const start = top + sign.offsetHeight + SPACE - room;
  const parts = time * 0.76; // slow enough by then
  const over = parts + JOINT;
  hide(sign, { duration: over });
  const words = sign.cloneNode(true) as HTMLElement;
  Object.assign(words.style, { left: `${sign.offsetLeft - parseFloat(box.style.left)}px`, width: `${sign.offsetWidth}px`, height: `${sign.offsetHeight}px` });
  box.append(words);
  // It stays over the sign for a few frames, because that can show a frame late.
  const show = (now: number) => {
    const [at, end] = [mix(start, top, within((screenTop() - start) / room)), screenTop()];
    draw(at, end, 1 - smooth(within((now - parts) / JOINT)));
    words.style.top = `${at}px`;
    words.style.clipPath = `inset(0 0 ${Math.max(at + sign.offsetHeight - end, 0)}px)`;
  };
  play(over + 60, show, () => box.remove());
}
