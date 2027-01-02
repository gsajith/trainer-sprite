// The `ways` line of .github/local-checks: fails when something on a way from one page to another jumps, lies over something else, fades, goes askew or
// comes too near the machine's edge. It skips itself when the branch changes no file that moves the machine.
//
// It goes round the site in Chromium and in WebKit, Safari's engine, at a phone's and a desktop's width, with one sprite in the box and with twelve. In every
// frame of every way it takes the place of the site's name, the machine, the second one where there are two, the box and each part on them, and as much of each as shows. `faults` then looks for:
// - more or less than one machine and one name
// - a name or a box that doesn't keep its distance to the machine, or a box that comes or goes at once
// - a part over another, other than how they lie at rest
// - an edge whose speed changes at once, which is a jump, or an abrupt start, stop or turn
// - an old part that leaves, or a new one that comes, on more than one axis
// - a part that shows within 8 pixels of the inside of the machine's border, and anything half see-through
// The travelling sprite lies over both panels and goes its own way, so of these only the jumps count for it.
// Once a way is over, nothing may be left paused either, and no tile edge-on.
//
// It also goes through a drawing on the home page, from the photo to the finished sprite and back, and to one that fails. It answers for the server there, so
// that none is asked for or paid. WAYS_ONLY=draw does only this part, in half a minute.
//
// And it deletes a sprite, signs in with an emailed link, goes to the account and back, and watches somebody else's drawing end without a sprite. No email is
// sent: it answers for the server there too, and puts the link into the dev database itself. WAYS_ONLY=sign does only this part.
// It signs out on a sprite's page and with a chosen photo.
//
// Then a guest without coins buys some: out of coins, a photo that is warned about or refused, a drawing that fails, a payment that is waited for and one that is
// there, and from two of these to the other pages. No checkout opens, and the coins are rows as well. WAYS_ONLY=buy does only this part.
//
// WAYS_ONLY=pairs goes from every page to every other one instead, for a guest and for a member, who also signs out and deletes the account. That takes four
// minutes, so nothing else does it.
//
// It stops at the start when a setting is missing without which nothing is for sale, except for the parts that buy nothing: WAYS_ONLY=draw and WAYS_ONLY=sign.
// A document that loads without a step that asks for it ends the way there, because everything after it would be about another page.
//
// The sprites, the accounts and the coins are made-up rows in the dev database, taken away at the end. For that it has to know the server's TYPESAFE_API_KEY, which makes the visitor's
// key: it starts a server of its own with one, or takes one from the environment for the server that .dev-url names.
import { type ChildProcess, spawn } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { type Browser, chromium, type Page, webkit } from "playwright-core";
import { PACKS, priceSetting } from "../lib/pack.ts";
import { applies } from "./outline-check.ts";
import { checkDatabase, CouldNotRunError, exitCode, openTwice } from "./preflight.ts";

const PATHS = [/^app\/machine\/(?!.*\.test\.)/, /^app\/@policy\//, /^app\/(account|go-back|over|policy|sprite-screen|sprite\/\[run\]\/no-sprite)\.tsx$/, /^app\/(sign-in|account)\/[^.]*\.(module\.css|tsx)$/, /^app\/(globals|policy\.module)\.css$/, /^lib\/look\.ts$/, /^scripts\/(ways|outline-check|preflight)\.ts$/];
/** Whether a change to this file can change a way. */
export const counts = (file: string) => PATHS.some((path) => path.test(file));

/** The settings that are missing for a pack to be for sale, as canBuy in lib/credits.ts and canSignIn in lib/auth/auth.ts want them. This script or its server gives the others. */
export const lacksToSell = (settings: Partial<Record<string, string>>) =>
  ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", ...PACKS.map(priceSetting), "BETTER_AUTH_SECRET", ...(settings.RESEND_API_KEY ? ["EMAIL_FROM"] : [])].filter((name) => !settings[name]);

type Rect = { x: number; y: number; width: number; height: number };
export type Part = Rect & {
  id: number;
  name: string;
  /** Of the last page, of this one, on both, or none of them: words on the grass. */
  of: "old" | "new" | "stays" | "grass";
  /** It lies on the dark screen that stays. */
  on?: boolean;
  /** As much of it as shows. */
  shows: Rect;
  opacity: number;
  /** It turns or grows where it stands, so its edges say little. */
  turns: boolean;
};
export type Frame = { /** How high the window is. */ window: number; time: number; moving: boolean; machines: number; names: number; machine: Rect; /** The second machine of a page that has two, and the sign over both. */ beside?: Rect; board?: Rect; name: Rect; boxes: Rect[]; parts: Part[]; /** How far inside the machine's border nothing shows. */ clear: number; travels: (Rect & { /** Its own clock, which this script would read a moment later. */ time: number })[] };

/** How much the speed of an edge may change in a millisecond, in pixels per millisecond: of the machine, the name and the box, and of what goes a longer way in less time, most of all keys that change places on a wide window. */
const [CALM, QUICK] = [0.02, 0.09];
/** What a browser's own rounding does, in pixels. */
const ROUNDS = 1.5;
const CLEAR = 8;
const STILL = "it doesn't move";
/** So much of a part can be under another at its rounded corner or in its shadow. */
const TOUCH = 3;

const over = (a: Rect, b: Rect) => Math.min(Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x), Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** What is wrong on one way. The first frame and the last are at rest. */
export function faults(frames: Frame[]): string[] {
  const wrong = new Map<string, string>(); // the first of each kind
  const say = (kind: string, { time }: Frame, text: string) => void (wrong.has(kind) || wrong.set(kind, `${Math.round(time)} ms: ${text}`));
  const [first, last] = [frames[0], frames.at(-1)!];
  const moving = frames.filter((one) => one.moving);
  // WebKit without a graphics card often draws only 2 to 4 frames of a way, even with nothing else running. Chromium goes the same way with all of its frames.
  if (moving.length < 2) return [STILL];

  const gaps = [first, last].map(({ name, machine }) => machine.y - name.y - name.height);
  const pair = (a: Part, b: Part) => [a.name, b.name].sort().join("|");
  const covers = (a: Part, b: Part) => over(a.shows, b.shows) > TOUCH && !(a.of === "stays" && b.on) && !(b.of === "stays" && a.on) && !(a.turns && b.turns && a.of === b.of); // tiles that flip side by side touch
  const resting = [first, last].flatMap(({ parts }) => parts.flatMap((a, i) => parts.slice(i + 1).filter((b) => covers(a, b)).map((b) => pair(a, b))));
  for (const frame of frames) {
    const { machine, name, boxes, parts } = frame;
    if (frame.machines !== 1) say("machines", frame, `${frame.machines} machines`);
    if (frame.names !== 1) say("names", frame, `${frame.names} names`);
    const gap = machine.y - name.y - name.height;
    if (gap < Math.min(...gaps) - ROUNDS || gap > Math.max(...gaps) + ROUNDS) say("gap", frame, `the name is ${gap.toFixed(1)} px from the machine, and ${gaps.map((one) => one.toFixed(1)).join(" and ")} at rest`);
    const wanted = [first, last].filter((one) => one.boxes[0]).map((one) => one.boxes[0].y - one.machine.y - one.machine.height);
    for (const box of boxes) if (wanted.length && !wanted.some((one) => Math.abs(box.y - machine.y - machine.height - one) < ROUNDS)) say("box", frame, `the box is ${(box.y - machine.y - machine.height).toFixed(1)} px from the machine, and ${wanted[0].toFixed(1)} at rest`);
    if (frame.moving && frame.clear < CLEAR) say("edge", frame, `parts show up to ${frame.clear} px from the machine's border`);
    parts.forEach((a, i) => {
      // A tile that is edge-on goes out of sight, because Safari doesn't draw it then.
      if (a.opacity > 0.02 && a.opacity < 0.98 && Math.min(a.shows.width, a.shows.height) > 8) say(`fade ${a.name}`, frame, `${a.name} is see-through (${a.opacity.toFixed(2)})`);
      for (const b of parts.slice(i + 1)) if (covers(a, b) && !resting.includes(pair(a, b))) say(`over ${a.name} ${b.name}`, frame, `${a.name} and ${b.name} overlap by ${over(a.shows, b.shows).toFixed(0)} px`);
      if (a.of === "grass") for (const panel of [machine, ...boxes]) if (over(a.shows, panel) > TOUCH) say(`grass ${a.name}`, frame, `${a.name} lies on a panel`);
    });
  }

  // A box shrinks to nothing and grows out of it, unless it is out of the window.
  frames.slice(1).forEach((now, i) => {
    const [a, b] = [frames[i].boxes[0], now.boxes[0]];
    const one = a ?? b;
    if (!a !== !b && one.width > 20 + 5 * (now.time - frames[i].time) && one.y < now.window) say("vanishes", now, `the box ${a ? "is gone" : "is there"} at once, ${one.width.toFixed(0)} px wide`);
  });

  // Each edge's way through the frames, with the time of each.
  const ways = new Map<string, { frames: Frame[]; rects: (Rect & { time?: number })[]; most: number; sides: ("left" | "top" | "right" | "bottom")[] }>();
  const add = (what: string, frame: Frame, rect: (Rect & { time?: number }) | undefined, most: number, sides: ("left" | "top" | "right" | "bottom")[] = ["left", "top", "right", "bottom"]) => {
    if (!rect) return;
    if (!ways.has(what)) ways.set(what, { frames: [], rects: [], most, sides });
    ways.get(what)!.frames.push(frame);
    ways.get(what)!.rects.push(rect);
  };
  for (const frame of frames) {
    // Below the window's edge a page of text can be as long as it wants.
    const inWindow = (one: Rect) => ({ ...one, height: Math.min(one.height, frame.window + 40 - one.y) });
    add("the machine", frame, inWindow(frame.machine), CALM);
    add("the second machine", frame, frame.beside && inWindow(frame.beside), QUICK);
    add("the sign over both machines", frame, frame.board, QUICK);
    add("the name", frame, frame.name, CALM);
    add("the box", frame, frame.boxes[0], CALM, ["top"]);
    add("the sprite", frame, frame.travels[0], CALM);
    for (const part of frame.parts) if (!part.turns && part.shows.width > 0 && part.shows.height > 0) add(`${part.name} #${part.id}`, frame, part, QUICK, ["left", "top"]);
  }
  const edge = { left: (r: Rect) => r.x, top: (r: Rect) => r.y, right: (r: Rect) => r.x + r.width, bottom: (r: Rect) => r.y + r.height };
  for (const [what, way] of ways)
    for (const side of way.sides) {
      const at = way.rects.map(edge[side]);
      for (let i = 2; i < at.length; i++) {
        const [a, b, c] = [i - 2, i - 1, i].map((one) => way.rects[one].time ?? way.frames[one].time);
        if (!(b > a && c > b)) continue;
        const change = Math.abs((at[i] - at[i - 1]) / (c - b) - (at[i - 1] - at[i - 2]) / (b - a));
        const allowed = (way.most * (c - a)) / 2 + ROUNDS / Math.min(c - b, b - a);
        if (change > allowed) say(`jump ${what}`, way.frames[i], `${what} jumps: its ${side} edge goes ${at.slice(i - 2, i + 1).map((one) => one.toFixed(1)).join(", ")} within ${(c - a).toFixed(0)} ms`);
      }
    }
  for (const id of new Set(moving.flatMap(({ parts }) => parts.filter(({ of }) => of === "old" || of === "new").map((one) => one.id)))) {
    const its = moving.flatMap(({ parts }) => parts.filter((one) => one.id === id && !one.turns && one.shows.width > 0 && one.shows.height > 0));
    const far = (places: number[]) => Math.max(...places) - Math.min(...places);
    const [across, down] = [far(its.map(({ x, width }) => x + width / 2)), far(its.map(({ y }) => y))]; // the middle, because a sign is as wide as its machine
    if (its.length && across > ROUNDS && down > ROUNDS) say(`askew ${id}`, moving[0], `${its[0].name} goes ${across.toFixed(0)} px across and ${down.toFixed(0)} px down`);
  }
  return [...wrong.values()];
}

/** Puts `window.ways` on the page: `start` keeps every frame until the way is over, and `frames` gives them. */
function watch() {
  const ids = new WeakMap<Element, number>();
  let count = 0;
  const rectOf = (one: Element) => {
    const { x, y, width, height } = one.getBoundingClientRect();
    return { x, y, width, height };
  };
  const cross = (a: Rect, b: Rect): Rect => {
    const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
    return { x, y, width: Math.max(Math.min(a.x + a.width, b.x + b.width) - x, 0), height: Math.max(Math.min(a.y + a.height, b.y + b.height) - y, 0) };
  };
  /** Within what an `inset()` leaves. */
  const cut = (rect: Rect, clip: string): Rect => {
    const inset = /^inset\(([^)]*?)( round .*)?\)$/.exec(clip.replace(/calc\(([^()]*)\)/g, (_, sum: string) => `${sum.replace(/ ([+-]) /g, "$1")}`));
    if (!inset) return rect;
    const length = (value: string, of: number) => [...value.matchAll(/([+-]?[\d.]+)(px|%)/g)].reduce((all, [, by, unit]) => all + (unit === "%" ? (+by * of) / 100 : +by), 0);
    const [top, right = top, bottom = top, left = right] = inset[1].split(" ");
    const by = [length(top, rect.height), length(right, rect.width), length(bottom, rect.height), length(left, rect.width)];
    return { x: rect.x + by[3], y: rect.y + by[0], width: Math.max(rect.width - by[1] - by[3], 0), height: Math.max(rect.height - by[0] - by[2], 0) };
  };
  /** What the rim leaves of the machine. */
  let inner: Rect | undefined;
  const partOf = (one: HTMLElement, of: Part["of"], name = one.innerText?.trim().replace(/\s+/g, " ").slice(0, 24) || one.localName, turns = false): Part => {
    if (!ids.has(one)) ids.set(one, ++count);
    const rect = rectOf(one);
    let [shows, opacity] = [rect, 1];
    for (let up: HTMLElement | null = one; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      opacity *= +style.opacity;
      if (up !== one && style.overflowX !== "visible") shows = cross(shows, rectOf(up));
      if (style.clipPath !== "none") shows = cross(shows, cut(rectOf(up), style.clipPath));
    }
    if (getComputedStyle(one).visibility === "hidden") shows = { ...shows, width: 0, height: 0 };
    // Of words only what they fill counts, and of a page of text as far as its last line that isn't hidden.
    if (one.matches("h2, h2 > span, p")) {
      const words = document.createRange();
      words.selectNodeContents(one.matches("h2") ? (one.firstElementChild ?? one) : one);
      shows = cross(shows, rectOf(words as unknown as Element));
    }
    if (one.matches("[data-text]")) {
      const end = Math.max(...[...one.querySelectorAll("p, li, h2")].filter((line) => getComputedStyle(line).visibility !== "hidden").map((line) => line.getBoundingClientRect().bottom));
      shows = cross(shows, { ...rect, height: end - rect.y });
    }
    if (inner) shows = cross(shows, inner);
    return { ...rect, id: ids.get(one)!, name: `"${name}"`, of, shows: cross(shows, { x: 0, y: 0, width: innerWidth, height: innerHeight }), opacity, turns: turns || getComputedStyle(one).transform.startsWith("matrix3d") };
  };
  const take = (time: number): Frame => {
    const seen = <T extends Element>(all: Iterable<T>) => [...all].filter((one) => !one.closest("[hidden]") && (!one.closest("[data-covered]") || one.closest("[data-back]")) && (one as unknown as HTMLElement).offsetWidth > 0 && !one.closest("[style*='opacity: 0']"));
    const machines = seen(document.querySelectorAll<HTMLElement>("[data-machine]"));
    const machine = machines.at(-1)!;
    const stage = machine.closest<HTMLElement>(":has(> h1)")!; // one of two machines stands deeper in it
    const [beside, board] = ["[data-beside]", "[data-board]"].map((which) => seen(stage.querySelectorAll<HTMLElement>(which)).map(rectOf)[0]);
    const rim = machine.querySelector<HTMLElement>(":scope > [data-rim]");
    const width = rim ? parseFloat(getComputedStyle(rim).borderTopWidth) : 0;
    const outer = rectOf(machine);
    inner = width ? { x: outer.x + width, y: outer.y + width, width: outer.width - 2 * width, height: outer.height - 2 * width } : undefined;
    const parts: Part[] = [];
    const lay = (all: Iterable<Element>, of: "old" | "new", stays: boolean) => {
      for (const one of all as Iterable<HTMLElement>) {
        if (!one.offsetWidth || one.matches("[data-pill], [data-hangs], [data-rim], [data-old]") || (one.matches("[data-second]") && !one.innerText) /* keys that wait, hidden */ || (of === "new" && one.ariaHidden === "true")) continue;
        const screen = one.matches("[data-screen]") || !!one.querySelector("[data-screen]");
        const swap = [one, ...one.querySelectorAll<HTMLElement>("[data-second]")].find((it) => it.matches("[data-second][data-moves]"));
        // The two keys of a finished sprite come one from each side.
        if (stays && !old && one.matches("[class*='keys']")) parts.push(...([...one.children] as HTMLElement[]).filter((key) => key.offsetWidth).map((key) => partOf(key, of)));
        else if (swap) parts.push(...([...swap.children] as HTMLElement[]).filter((set) => set.offsetWidth && set.innerText).map((set) => partOf(set, of))); // one set goes out as the other comes in
        else if (!screen || !stays) parts.push(partOf(one, of, screen ? `${of} screen` : undefined));
        else {
          if (of === "new") parts.push(partOf(one, "stays", "screen"));
          for (const unit of one.querySelectorAll<HTMLElement>("[data-flips], [data-first] > *, canvas[role=img], [data-scene], [data-controls] > *")) if (unit.offsetWidth && !unit.closest("[data-flips]")?.parentElement?.closest("[data-flips]")) parts.push({ ...partOf(unit, of, unit.matches("canvas") ? "the picture" : unit.matches("[data-controls] > *") ? undefined : "a tile", unit.matches("[data-flips], [data-first] > *")), on: true });
        }
      }
    };
    const old = machine.querySelector(":scope > [data-old]");
    // Signing in changes what is on one machine: the title, the field and the words after it.
    const signs = !old && !("moves" in machine.dataset) && !!machine.querySelector("[data-screen] form");
    // One dark screen that stays has the last one's parts on a copy without a background.
    const inside = !old && !!machine.dataset.stage; // on its way inside one page
    const stays = inside || (!!old && [...old.children].some((one) => (one as HTMLElement).style.borderColor === "transparent"));
    lay(machine.children, "new", stays);
    if (old) lay(old.children, "old", stays);
    if (signs) {
      parts.length = 0;
      for (const one of machine.querySelectorAll<HTMLElement>("h2 > span, [data-open] [data-second] > div, form button")) if (one.offsetWidth) parts.push(partOf(one, "stays"));
    }
    // A dark screen lies under its own parts.
    const boxes = seen(stage.querySelectorAll<HTMLElement>(":scope > section")).filter((one) => getComputedStyle(one).visibility !== "hidden").map(rectOf).filter(({ width }) => width > 1);
    return {
      window: innerHeight,
      time,
      // A drawing goes from stage to stage, the box closes and opens, and a photo, a strip or a pill moves by itself.
      moving: "moves" in machine.dataset || (!old && !machine.dataset.stage && machine.getAnimations({ subtree: true }).some((move) => move.playState === "running" && move.effect?.getComputedTiming().endTime !== Infinity)) || (!!machine.dataset.stage && machine.dataset.stage !== "waiting") || !!stage.querySelector("[data-shuts]"),
      machines: machines.length,
      names: seen(document.querySelectorAll("h1")).length,
      machine: rectOf(machine),
      beside,
      board,
      name: rectOf(stage.querySelector("h1")!),
      boxes,
      parts,
      // Without a rim on it, as near as anything on it shows.
      clear: rim ? rectOf(rim).x + width - outer.x - machine.clientTop : Math.min(...parts.filter(({ shows }) => shows.width && shows.height).map(({ shows }) => Math.min(shows.x - outer.x, outer.x + outer.width - shows.x - shows.width) - machine.clientLeft)),
      travels: [...document.querySelectorAll<HTMLElement>("canvas[data-travels]")].filter((one) => one.dataset.travels).map((one) => { const [x, y, width, height, time] = one.dataset.travels!.split(" ").map(Number); return { x, y, width, height, time }; }),
    };
  };
  let frames: Frame[] = [];
  let on = false;
  // An observer of sizes hears of a change after all that the page itself does in a frame, and before the browser paints it.
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;height:1px";
  let turn = 0;
  new ResizeObserver(() => {
    if (on && document.querySelector("[data-machine]")) {
      const frame = take(Number(document.timeline.currentTime));
      // One at rest before it all is enough.
      if (!frame.moving && frames.every(({ moving }) => !moving)) frames = [frame];
      else frames.push(frame);
    }
  }).observe(probe);
  const look = () => {
    if (!probe.isConnected) document.body?.append(probe);
    probe.style.width = `${(turn = 1 - turn) + 1}px`;
    requestAnimationFrame(look);
  };
  look();
  window.ways = { start: () => ((frames = []), (on = true)), frames: () => ((on = false), frames.map((one) => ({ ...one, time: one.time - (frames.find(({ moving }) => moving)?.time ?? 0) }))) };
}
declare global {
  interface Window {
    ways: { start: () => void; frames: () => Frame[] };
  }
}

/** A visitor with so many made-up sprites in the dev database, and one that is still being drawn. */
function visitor(address: string, key: string, sprites: number) {
  const sql = neon(address);
  const cookie = randomUUID();
  const who = createHmac("sha256", key).update(`browser:${cookie}`).digest("hex"); // as browserKey in lib/access.ts
  const image = readFileSync("public/examples/coat/sprite.png").toString("base64");
  const runs = Array.from({ length: sprites }, () => randomUUID());
  const making = randomUUID();
  const add = async () => {
    await sql.query("insert into sprite_runs (id, visitor, started, sprite, scaled) select id, $1, now() - n * interval '40 minutes', decode($3, 'base64'), decode($3, 'base64') from unnest($2::uuid[]) with ordinality as all_runs (id, n)", [who, runs, image]);
    await sql.query("insert into sprite_runs (id, visitor, started) values ($1, $2, now())", [making, who]);
  };
  const fail = async () => {
    await sql.query("delete from sprite_runs where id = $1", [making]);
  };
  const clear = async () => {
    await sql.query("delete from sprite_runs where visitor = $1", [who]);
  };
  return { cookie, runs, making, add, fail, clear };
}
type Visitor = ReturnType<typeof visitor>;

/** A guest whose free sprite is used, and who gets coins without paying. */
function buyer(address: string, key: string) {
  const sql = neon(address);
  const own = visitor(address, key, 3);
  const coins = randomBytes(32).toString("base64url");
  const browser = createHash("sha256").update(coins).digest("hex"); // as keyOfGuest in lib/guest.ts
  const add = async () => {
    await own.add();
    await sql.query("update sprite_runs set free_for = visitor, free_browser = visitor, free_slot = 1 where id = $1", [own.runs[0]]); // as freeSpriteKey in lib/access.ts on a dev server
  };
  const buy = async () => void (await sql.query("insert into credit_purchases (checkout_session, browser, credits) values ($1, $2, 30)", [`cs_test_ways_${randomUUID()}`, browser])); // the start that a test purchase has
  const spend = async () => void (await sql.query("delete from credit_purchases where browser = $1", [browser]));
  const clear = async () => {
    const all = await Promise.allSettled([own.clear(), spend()]);
    for (const one of all) if (one.status === "rejected") throw one.reason;
  };
  return { ...own, coins, buy, spend, add, clear };
}

/** A visitor who signs in with an emailed link that is there already, and somebody else whose drawing they watch. */
function signer(address: string, key: string) {
  const sql = neon(address);
  const [own, other] = [visitor(address, key, 2), visitor(address, key, 0)];
  const [token, old, third, email] = [randomUUID(), randomUUID(), randomUUID(), `ways-${randomUUID()}@example.com`];
  const [link, used, again] = [token, old, third].map((one) => `magic-link:${createHash("sha256").update(one).digest("hex")}`); // as linkEmail in lib/auth/auth.ts
  const add = async () => {
    await Promise.all([own.add(), other.add()]);
    await sql.query("insert into verifications (id, identifier, value, \"expiresAt\") select one, one, $2, now() + interval '15 minutes' from unnest($1::text[]) as links (one)", [[link, used, again], JSON.stringify({ type: "magic-link", email })]); // as Better Auth stores it
  };
  const spend = async (links: string[]) => void (await sql.query("delete from verifications where identifier = any($1)", [links]));
  const clear = async () => {
    const kept = sql.query("delete from sprite_runs where id = $1", [own.runs[0]]).then(() => sql.query("delete from members where email = $1", [email])); // its session goes with it
    const all = await Promise.allSettled([own.clear(), other.clear(), spend([link, used, again]), kept]);
    for (const one of all) if (one.status === "rejected") throw one.reason;
  };
  /** The account made the sprite that the tour doesn't delete, so it is somebody else's for who signs out. */
  const keep = async () => void (await sql.query("update sprite_runs set visitor = id::text, made_by = (select id from members where email = $2) where id = $1", [own.runs[0], email]));
  return { ...own, keep, other, again: `/sign-in/link?token=${third}`, link: `/sign-in/link?token=${token}`, old: `/sign-in/link?token=${old}`, spend: () => spend([used]), add, clear };
}

/** Errors in the page, and what the browser itself says is wrong, such as a shape with NaN in it. A page of a sprite that is gone answers 404, which is no fault. */
function collect(page: Page, errors: (string | undefined)[]) {
  page.on("pageerror", (error) => error.message !== "Load failed" && errors.push(sayable(error))); // WebKit says that of a request that an address opened anew cuts off
  page.on("console", (said) => said.type() === "error" && !said.text().startsWith("Failed to load resource") && errors.push(sayable(new Error(said.text()))));
}

/** What went wrong at a step, in words that can be printed. */
export class StepError extends Error {}

/** Opens addresses, and fails a step during which a document loads that it didn't open. */
export function watchLoads(page: Pick<Page, "on" | "goto">, where: string) {
  let loads = 0;
  page.on("domcontentloaded", () => loads++);
  return {
    open: async (address: string) => {
      await page.goto(address);
      loads = 0;
    },
    during: async (step: string, work: () => Promise<void>) => {
      const at = `${step} at ${where}`;
      try {
        await work();
      } catch (error) {
        throw new StepError(`${at}: ${loads ? "the page reloaded" : sayable(error)}`);
      }
      if (loads) throw new StepError(`${at}: the page reloaded`);
    },
  };
}

/** What to print of an error. Any but the script's own is only named, because its message can hold what the database says, and the log can end up on a pull request. In a terminal WAYS_ALL shows all of it. */
const sayable = (error: unknown) => {
  if (error instanceof CouldNotRunError || error instanceof StepError) return error.message;
  if (process.env.WAYS_ALL && process.stdout.isTTY) return error instanceof Error ? error.stack : String(error);
  const name = ["Error", "TypeError", "ReferenceError", "RangeError", "TimeoutError", "NeonDbError"].find((one) => error instanceof Error && error.name === one); // a browser takes the start of a thrown text for the name
  return `an error (${name ?? "unknown"}). In a terminal WAYS_ALL=1 shows it`;
};

/** The way round: a link's address, a sprite in the box or the one being drawn, the page's Back key, or the browser's own. */
const TOUR = ["sprite", "Back", "sprite", "browser back", "browser forward", "browser back", "sprite, then Back halfway", "drawing", "Back", "/sign-in", "Back", "/privacy", "/terms", "browser back", "Back", "/privacy", "Back, then browser forward halfway", "Back", "/coins", "/privacy", "Back, then browser forward halfway", "Back", "Back"];
/** Of a guest who signs in. "load" opens an address anew, which is no way. */
const SIGNS = ["sprite", "Delete", "Make a sprite", "/sign-in", "Sign in with your email", "Email me a link, refused", "Back", "/sign-in", "Sign in with your email", "Email me a link", "Use a different email", "Back", "load an old link", "Sign in, used elsewhere", "load the link", "Sign in", "/account", "Back", "load the account's sprite", "Sign out", "load another link", "Sign in", "a photo", "Sign out", "load the drawing", "no sprite"];
/** Those that stay on the page. */
const INSIDE = ["Sign in with your email", "Email me a link", "Email me a link, refused", "Use a different email", "a photo", "Sign out"];
/** Of a guest without coins, on the home page and the page of packs. Each step says what the machine shows after it. No checkout opens: a pack is pressed with a photo that can't be sent, and coins come into the dev database. */
const BUYS: [step: string, shows: string][] = [
  ["a photo", "make my sprite"],
  ["Make my sprite", "out of coins"],
  ["Back", "make my sprite"],
  ["the coin slot", "out of coins"],
  ["coins come", "make my sprite"],
  ["a warning", "we can't see all of you"],
  ["a refusal after Continue anyway", "couldn't use that photo"],
  ["a photo", "make my sprite"],
  ["a failure", "failed to render"],
  ["no photo", "isn't a photo"],
  ["a photo", "make my sprite"],
  ["the free sprite is used", "out of coins"],
  ["Back", "make my sprite"],
  ["a broken photo", "make my sprite"],
  ["the coin slot", "out of coins"],
  ["30 coins", "isn't a photo"],
  // From these two to every other page and back. The other states of the home page have the same parts.
  ...["sprite", "/coins", "/sign-in", "/privacy", "/pricing"].flatMap((to): [string, string][] => [["the coin slot", "out of coins"], [to, ""], ["Back", ""], ...(to === "/privacy" || to === "/pricing" ? [["Back", "trainer sprite"] as [string, string]] : [])]),
  // The page of packs has the link to the prices too.
  ["the coin slot", "out of coins"],
  ["/coins", ""],
  ["/pricing", ""],
  ["Back", ""],
  ["Back", ""],
  ["Back", "trainer sprite"],
  ...["sprite", "/coins", "/sign-in", "/privacy"].flatMap((to): [string, string][] => [["no photo", "isn't a photo"], [to, ""], ["Back", ""]]),
  // The home page says so again after the way back.
  ...["sprite", "/coins"].flatMap((to): [string, string][] => [["load a payment that isn't confirmed", "aren't here yet"], [to, ""], ["Back", "aren't here yet"]]),
  ["load a payment that isn't confirmed", "aren't here yet"],
  ["no photo", "isn't a photo"],
  ["a photo", "aren't here yet"],
  ["the payment is confirmed", "make my sprite"],
  ["load the packs after paying", "added"],
  ["Back to home", "trainer sprite"],
  ["browser back", ""],
  ["browser forward", ""],
];
/** No way leads from one sprite to another one. */
const bothSprites = (a: string, b: string) => [a, b].every((one) => one.startsWith("/sprite/"));
/** From each of these pages to each other one and back. */
const pairs = (pages: string[]) => pages.flatMap((from, i) => [...(i > 1 ? ["/", from] : i ? [from] : []), ...pages.slice(i + 1).flatMap((to) => (bothSprites(from, to) ? [] : [to, from]))]);
const between = (own: Visitor, theirs: string) => ["/", `/sprite/${own.runs[1]}`, `/sprite/${theirs}`, `/sprite/${own.making}`, `/sprite/${randomUUID()}`, "/coins", "/privacy", "/terms"];
/** A member's account with every other page, and the two ways out of it. */
const asMember = (pages: string[]) => ["load the link", "Sign in", ...pages.flatMap((page) => ["/account", page]), "/account", "Sign out", "load an old link", "Sign in", "/account", "Delete your account", "Make a sprite"];
/** The same without another page: a photo and its drawing, which this script answers itself, so that none is asked for or paid. */
const DRAWS = ["a photo", "another photo", "Make my sprite", "the sprite", "New photo", "a photo", "Make my sprite", "the sprite", "a photo", "Make my sprite", "the sprite, then New photo halfway", "another photo", "Make my sprite", "the sprite, then a photo halfway", "Make my sprite", "no sprite"];
/** Until when each of them moves. */
const OVER: Record<string, string> = { "Make my sprite": "waiting" };
const WINDOWS = [
  { width: 390, height: 844 },
  { width: 1000, height: 900 },
];

async function round(browser: Browser, engine: string, url: string, viewport: (typeof WINDOWS)[number], { cookie, runs, making, ...more }: Visitor & { other?: Visitor; link?: string; old?: string; again?: string; spend?: () => Promise<void>; keep?: () => Promise<void>; tour?: string[] }, only?: string): Promise<boolean> {
  const context = await browser.newContext({ viewport, colorScheme: "dark" });
  await context.addCookies([{ name: "visitor", value: cookie, url }]);
  const page = await context.newPage();
  const errors: (string | undefined)[] = [];
  collect(page, errors);
  await page.addInitScript(watch);
  const loads = watchLoads(page, `${viewport.width} px in ${engine}`);
  page.on("dialog", (one) => one.accept()); // whether to delete it
  let [failed, refused] = [false, false];
  if (more.other) {
    await page.route((to) => to.pathname.startsWith("/api/auth/sign-in"), (route) => route.fulfill(refused ? { status: 500, json: {} } : { json: { status: true } }));
    await page.route((to) => to.pathname === "/api/sprite", (route) => route.fulfill({ json: { run: more.other!.making, ...(failed ? { state: "failed", error: "failed" } : { state: "running" }) } }));
  }
  await openTwice(() => loads.open(url));
  await page.waitForTimeout(1500);
  const sprite = `/sprite/${runs[Math.min(1, runs.length - 1)]}`;
  let good = true;
  let from = "/";
  const tour = more.tour ?? (more.other ? SIGNS : runs.length > 1 ? TOUR : TOUR.slice(0, 2)); // the box is the only difference
  for (const step of tour) {
    await loads.during(step, async () => {
      if (step.startsWith("load")) {
        if (step === "load the account's sprite") await more.keep!();
        await loads.open(url + (step === "load the link" ? more.link : step === "load an old link" ? more.old : step === "load another link" ? more.again : step === "load the account's sprite" ? `/sprite/${runs[0]}` : `/sprite/${more.other!.making}`));
        from = new URL(page.url()).pathname.replace(/\/sprite\/.*/, "a drawing");
        await page.waitForTimeout(1500);
        return;
      }
      refused = step.endsWith("refused");
      if (step.startsWith("Email me a link")) await page.fill("#email", "somebody@example.com");
      await page.evaluate(() => {
        const row = document.querySelector("section ul");
        if (row) row.scrollLeft = 60;
      });
      await page.waitForTimeout(300);
      await page.evaluate(() => window.ways.start());
      await page.waitForTimeout(60);
      const [first, second] = step.split(", then ");
      const start = new URL(page.url()).pathname;
      if (step === "Sign in, used elsewhere") await more.spend!();
      if (step === "no sprite") {
        await more.other!.fail();
        failed = true;
      } else if (step === "a photo") await page.locator("input[type=file]").first().setInputFiles("public/examples/jersey/photo.jpg");
      else await press(page, first === "sprite" ? sprite : first === "drawing" ? `/sprite/${making}` : first.replace(/, (used elsewhere|refused)/, ""));
      if (!INSIDE.includes(step) || start === "/account") await page.waitForFunction(() => document.querySelector("[data-machine][data-moves]"), null, { timeout: 8000 }).catch(() => {});
      else if (step === "Sign out") await page.getByRole("link", { name: "Sign in", exact: true }).first().waitFor();
      if (second) {
        await page.waitForTimeout(450);
        await press(page, second.replace(" halfway", ""));
        await page.waitForFunction((start) => location.pathname === start, start, { timeout: 8000 });
        await page.waitForTimeout(100);
      }
      await page.waitForFunction(() => !document.querySelector("[data-machine][data-moves]"), null, { timeout: 8000 });
      await page.waitForTimeout(700); // what a page does after it has taken over, as the coins page's keys
      const wrong = faults(await page.evaluate(() => window.ways.frames()));
      if (await page.evaluate(() => document.getAnimations().some((one) => one.playState === "paused"))) wrong.push("something is left standing halfway");
      if (await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-flips]")].some((one) => one.checkVisibility({ visibilityProperty: true }) && Math.abs(new DOMMatrix(getComputedStyle(one).transform).m22) < 0.01))) wrong.push("a tile that has flipped away still shows, edge-on");
      const to = new URL(page.url()).pathname.replace(runs[0], "").replace(/\/sprite\/.*/, "a sprite");
      if (wrong.length || only) console.log(`${wrong.length ? "WRONG" : "good"}: ${from} to ${to} (${step}) at ${viewport.width} px in ${engine} with ${runs.length} in the box${wrong.map((one) => `\n    ${one}`).join("")}`);
      good &&= !wrong.length;
      from = to;
    });
  }
  for (const error of errors) console.log(`ERROR at ${viewport.width} px in ${engine}: ${error}`);
  await context.close();
  if (good) console.log(`${engine} at ${viewport.width} px with ${runs.length} in the box: all ${tour.filter((step) => !step.startsWith("load")).length} ways${more.tour ? " between any two pages" : more.other ? " of signing in and of a sprite that is gone" : ""} are good`);
  return good && !errors.length;
}

/** Goes through what somebody without coins sees, and what can be wrong with a photo. */
async function buys(browser: Browser, engine: string, url: string, viewport: (typeof WINDOWS)[number], { cookie, coins, runs, buy, spend }: ReturnType<typeof buyer>, only?: string): Promise<boolean> {
  const context = await browser.newContext({ viewport, colorScheme: "dark" });
  await context.addCookies([{ name: "visitor", value: cookie, url }, { name: "coins", value: coins, url }]);
  const page = await context.newPage();
  const errors: (string | undefined)[] = [];
  collect(page, errors);
  await page.addInitScript(watch);
  const loads = watchLoads(page, `${viewport.width} px in ${engine}`);
  let answer: object = {};
  // A GET asks whether the drawing in the box has ended. An answer that says yes makes the page read itself again every 4 seconds, together with the wait for a payment, and Next.js then loads it anew.
  await page.route((to) => to.pathname === "/api/sprite", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { state: "running" } });
    await sleep(600); // about as a server would. An answer within the 200 ms in which the strip folds shut makes the machine jump (useGlide)
    await route.fulfill({ json: answer });
  });
  await page.route((to) => to.pathname === "/api/credits/stage", (route) => route.fulfill({ status: 204 })); // what it notes stays in the database
  await openTwice(() => loads.open(url));
  await page.waitForTimeout(1500);
  const key = (name: string) => page.getByRole("button", { name }).last().click();
  const choose = (file: Parameters<ReturnType<Page["locator"]>["setInputFiles"]>[0]) => page.locator("input[type=file]").first().setInputFiles(file);
  const file = (name: string, mimeType: string) => ({ name, mimeType, buffer: Buffer.from("no picture") });
  /** Comes back from the checkout, whose page was never open. */
  const back = async (address: string, notes: Record<string, string>) => {
    await page.evaluate((notes) => Object.entries(notes).forEach(([name, value]) => sessionStorage.setItem(name, value)), notes);
    await loads.open(url + address);
  };
  const does: Record<string, () => Promise<unknown>> = {
    "a photo": () => choose("public/examples/jersey/photo.jpg"),
    "a broken photo": () => choose(file("photo.jpg", "image/jpeg")),
    "no photo": () => choose(file("words.txt", "text/plain")),
    "the coin slot": () => page.locator("[data-machine] button[class*='slot']").last().click(),
    "coins come": async () => (await buy(), page.evaluate(() => (window as unknown as { next: { router: { refresh: () => void } } }).next.router.refresh())),
    "a warning": () => ((answer = { warning: "not-whole" }), key("Make my sprite")),
    "a refusal after Continue anyway": () => ((answer = { error: "refused" }), key("Continue anyway")),
    "a failure": () => ((answer = { error: "failed" }), key("Make my sprite")),
    "the free sprite is used": async () => (await spend(), (answer = { error: "free-used" }), key("Make my sprite")),
    "Make my sprite": () => key("Make my sprite"),
    "30 coins": () => key("30 coins"),
    "Back to home": async () => (await page.getByRole("link", { name: "Back to home" }).or(page.getByRole("button", { name: "Back to home" })).last().click(), page.waitForURL((to) => to.pathname === "/")),
    "load a payment that isn't confirmed": () => back("/?coins=wait&attempt=1", { "credits-before": "0", "from-pack-keys": "guest", "attempt-left": "1" }),
    "the payment is confirmed": buy,
    "load the packs after paying": () => back("/coins?coins=added", { "left-coins-page": JSON.stringify({ by: "guest", had: 0 }) }),
  };
  let good = true;
  for (const [step, shows] of BUYS) {
    await loads.during(step, async () => {
      await page.evaluate(() => window.ways.start());
      await page.waitForTimeout(60);
      await (does[step] ?? (() => press(page, step === "sprite" ? `/sprite/${runs[1]}` : step)))();
      if (shows) await page.waitForFunction((shows) => [...document.querySelectorAll<HTMLElement>("[data-machine]")].at(-1)?.innerText.toLowerCase().replace(/\s+/g, " ").includes(shows), shows, { timeout: 9000 });
      else await page.waitForFunction(() => document.querySelector("[data-machine][data-moves]"), null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(300);
      await page.waitForFunction(() => !document.querySelector("[data-machine][data-moves]"), null, { timeout: 8000 });
      await page.waitForTimeout(1300);
      if (step.startsWith("load")) return;
      const wrong = faults(await page.evaluate(() => window.ways.frames())).filter((one) => !(step === "no photo" && one === STILL)); // a strip that says something else as high as before
      if (wrong.length || only) console.log(`${wrong.length ? "WRONG" : "good"}: ${step} at ${viewport.width} px in ${engine}${wrong.map((one) => `\n    ${one}`).join("")}`);
      good &&= !wrong.length;
    });
  }
  for (const error of errors) console.log(`ERROR at ${viewport.width} px in ${engine}: ${error}`);
  await context.close();
  if (good) console.log(`${engine} at ${viewport.width} px: all ${BUYS.filter(([step]) => !step.startsWith("load")).length} steps without coins are good`);
  return good && !errors.length;
}

/** Goes through a drawing on the home page. */
async function draw(browser: Browser, engine: string, url: string, viewport: (typeof WINDOWS)[number], { cookie }: { cookie: string }, only?: string): Promise<boolean> {
  const context = await browser.newContext({ viewport, colorScheme: "dark" });
  await context.addCookies([{ name: "visitor", value: cookie, url }]);
  const page = await context.newPage();
  const errors: (string | undefined)[] = [];
  collect(page, errors);
  await page.addInitScript(watch);
  const loads = watchLoads(page, `${viewport.width} px in ${engine}`);
  const sprite = `data:image/png;base64,${readFileSync("public/examples/jersey/sprite.png").toString("base64")}`;
  let run: string | undefined;
  let answer: object = { state: "running" };
  await page.route((to) => to.pathname === "/api/sprite", async (route) => {
    const request = route.request();
    if (request.method() === "POST") [run, answer] = [request.headers()["x-run"], { state: "running" }];
    await route.fulfill({ json: { run, ...answer } });
  });
  await openTwice(() => loads.open(url));
  await page.waitForTimeout(1500);
  const stage = () => page.evaluate(() => document.querySelector<HTMLElement>("[data-machine]")!.dataset.stage);
  const choose = (name: string) => page.locator("input[type=file]").first().setInputFiles(`public/examples/${name}/photo.jpg`);
  let good = true;
  for (const step of DRAWS) {
    await loads.during(step, async () => {
      await page.evaluate(() => window.ways.start());
      await page.waitForTimeout(60);
      if (step === "a photo") await choose("jersey");
      else if (step === "another photo") await choose("coat");
      else if (step.startsWith("the sprite")) answer = { state: "done", sprite, scaled: sprite };
      else if (step === "no sprite") answer = { state: "failed", error: "failed" };
      else await page.getByRole("button", { name: step }).click();
      await page.waitForFunction((from) => (document.querySelector<HTMLElement>("[data-machine]")!.dataset.stage ?? "") !== from, (await stage()) ?? "", { timeout: step.includes("photo") ? 700 : 6000 }).catch(() => {});
      if (step.endsWith("halfway")) {
        await page.waitForFunction(() => document.querySelector<HTMLElement>("[data-machine]")!.dataset.stage === "arrive");
        await page.waitForTimeout(1000); // the controls slide in then
        if (step.includes("a photo")) await choose("jersey");
        else await page.getByRole("button", { name: "New photo" }).click();
      }
      await page.waitForFunction((end) => (document.querySelector<HTMLElement>("[data-machine]")!.dataset.stage ?? "") === end, OVER[step] ?? "", { timeout: 9000 });
      await page.waitForTimeout(800);
      const wrong = faults(await page.evaluate(() => window.ways.frames()));
      if (wrong.length || only) console.log(`${wrong.length ? "WRONG" : "good"}: ${step} at ${viewport.width} px in ${engine}${wrong.map((one) => `\n    ${one}`).join("")}`);
      good &&= !wrong.length;
    });
  }
  for (const error of errors) console.log(`ERROR at ${viewport.width} px in ${engine}: ${error}`);
  await context.close();
  if (good) console.log(`${engine} at ${viewport.width} px: all ${DRAWS.length} steps of a drawing are good`);
  return good && !errors.length;
}

async function press(page: Page, what: string) {
  if (what === "browser back") return void (await page.evaluate(() => history.back()));
  if (what === "browser forward") return void (await page.evaluate(() => history.forward()));
  if (what === "Sign out") return page.locator("[popover] button").last().evaluate((one: HTMLElement) => one.click()); // in the closed menu
  if ([...INSIDE, "Delete", "Sign in", "Make a sprite", "Delete your account"].includes(what)) return page.getByRole(what === "Make a sprite" ? "link" : "button", { name: what, exact: true }).last().evaluate((one: HTMLElement) => one.click());
  await page.evaluate((what) => {
    const all = [...document.querySelectorAll<HTMLElement>(what === "Back" ? "[data-machine] > [data-pill]" : `a[href="${what}"]`)].filter((one) => !one.closest("[data-covered], [inert]"));
    const next = (window as unknown as { next: { router: { push: (to: string) => void } } }).next;
    if (all.length) all.at(-1)!.click();
    else next.router.push(what); // no link to it on this page
  }, what);
}

/** The server that .dev-url names when its key is known, or one of its own. */
async function server(key: string | undefined, database: string): Promise<{ url: string; key: string; child?: ChildProcess }> {
  const answers = async () => {
    const url = existsSync(".dev-url") ? readFileSync(".dev-url", "utf8").trim() : "";
    return url && (await fetch(url).catch(() => null)) ? url : undefined;
  };
  const running = await answers();
  if (running && key) return { url: running, key };
  if (running) throw new CouldNotRunError("could not run: a dev server runs here with a key of its own. Stop it, or give its TYPESAFE_API_KEY to this script");
  const own = key ?? randomUUID();
  const child = spawn(process.execPath, ["scripts/dev.mjs"], { stdio: "ignore", env: { ...process.env, DATABASE_URL: database, TYPESAFE_API_KEY: own, SPRITE_FAKE: "1" } });
  for (let waited = 0; waited < 60_000 && child.exitCode === null; waited += 500) {
    await sleep(500);
    const url = await answers();
    if (url) return { url, key: own, child };
  }
  child.kill();
  throw new CouldNotRunError("could not run: the dev server didn't start. npm run dev says why");
}

async function main() {
  if (!applies(counts)) return console.log("Skipped: the branch changes no file that moves the machine.");
  // The rows go into the dev database, whatever address this shell has.
  const settings = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
  await checkDatabase(settings.DATABASE_URL);
  const lacking = ["draw", "sign"].includes(process.env.WAYS_ONLY ?? "") ? [] : lacksToSell({ ...settings, ...process.env });
  if (lacking.length) throw new CouldNotRunError(`could not run: nothing is for sale without ${lacking.join(", ")}. Set it in .env.local or for this run`);
  const { url, key, child } = await server(process.env.TYPESAFE_API_KEY ?? settings.TYPESAFE_API_KEY, settings.DATABASE_URL!);
  const all = [1, 12].map((sprites) => visitor(settings.DATABASE_URL!, key, sprites));
  const signers = [chromium, webkit].map(() => WINDOWS.map(() => signer(settings.DATABASE_URL!, key)));
  const buyers = [chromium, webkit].map(() => WINDOWS.map(() => buyer(settings.DATABASE_URL!, key)));
  const made = [...all, ...signers.flat(), ...buyers.flat()];
  const does = (part: string) => (process.env.WAYS_ONLY ?? part) === part;
  const [, many] = all;
  try {
    const added = await Promise.allSettled(made.map((one) => one.add())); // both have ended before anything is cleared
    if (added.some((one) => one.status === "rejected")) throw new CouldNotRunError("could not run: the dev database refused the made-up sprites");
    for (const path of ["/", `/sprite/${all[0].making}`, "/sign-in", "/sign-in/link", "/account", "/privacy", "/terms", "/pricing", "/coins", `/sprite/${all[0].runs[0]}`]) await fetch(url + path); // the first visit builds each page
    const results = await Promise.allSettled( // all have ended before anything is cleared
      Object.entries({ chromium, webkit }).flatMap(([engine, kind], i) => WINDOWS.map(async (viewport, j) => {
        const browser = await kind.launch({ headless: true });
        const good = [];
        try {
          if (does("round")) for (const one of all) good.push(await round(browser, engine, url, viewport, one, process.env.WAYS_ALL));
          if (does("sign")) good.push(await round(browser, engine, url, viewport, signers[i][j], process.env.WAYS_ALL));
          if (process.env.WAYS_ONLY === "pairs") {
            const pages = between(many, all[0].runs[0]);
            good.push(await round(browser, engine, url, viewport, { ...many, tour: pairs([...pages, "/sign-in"]) }, process.env.WAYS_ALL));
            good.push(await round(browser, engine, url, viewport, { ...signers[i][j], tour: asMember(pages) }, process.env.WAYS_ALL));
          }
          if (does("buy")) good.push(await buys(browser, engine, url, viewport, buyers[i][j], process.env.WAYS_ALL));
          if (does("draw")) good.push(await draw(browser, engine, url, viewport, all[1], process.env.WAYS_ALL));
        } finally {
          await browser.close();
        }
        return good;
      })),
    );
    if (results.some((one) => one.status === "fulfilled" && one.value.includes(false))) process.exitCode = 1;
    const stopped = results.flatMap((one) => (one.status === "rejected" ? [one.reason] : []));
    for (const reason of stopped.slice(1)) console.error(`ways: ${sayable(reason)}`);
    if (stopped.length) throw stopped[0];
  } finally {
    child?.kill();
    const cleared = await Promise.allSettled(made.map((one) => one.clear())); // what stopped the run is what counts, so nothing is thrown here
    if (cleared.some(({ status }) => status === "rejected")) {
      console.error("ways: the made-up sprites or accounts could not be taken away");
      process.exitCode = 1;
    }
  }
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`ways: ${sayable(error)}`);
    process.exitCode = exitCode(error);
  });
