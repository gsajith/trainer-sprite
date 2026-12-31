import { EventEmitter } from "node:events";
import { expect, test } from "vitest";
import { counts, faults, type Frame, lacksToSell, type Part, watchLoads } from "./ways.ts";

test("the ways are filmed for what moves the machine, not for other files", () => {
  for (const file of ["app/machine/hand-over.ts", "app/machine/travel.ts", "app/machine/box.module.css", "app/policy.tsx", "app/@policy/page.tsx", "app/account.tsx", "app/sprite-screen.tsx", "app/sign-in/sign-in-form.tsx", "app/account/account.module.css", "lib/look.ts", "scripts/ways.ts"]) expect(counts(file), file).toBe(true);
  for (const file of ["README.md", "app/machine/hand-over.test.ts", "app/page.tsx", "app/sign-in/sign-in-form.test.ts", "lib/credits.ts"]) expect(counts(file), file).toBe(false);
});

const part = (id: number, name: string, of: Part["of"], x: number, y = 300): Part => {
  const rect = { x, y, width: 200, height: 50 };
  // The machine's inside goes from 20 to 380.
  const left = Math.max(x, 20);
  return { ...rect, id, name, of, shows: { x: left, y, width: Math.max(Math.min(x + 200, 380) - left, 0), height: 50 }, opacity: 1, turns: false };
};
const soft = (at: number) => at * at * (3 - 2 * at);

/** A good way of 700 ms, a frame every 17: the machine goes down by 100 with its name and box, one key leaves to the left and another comes from the right. `change` spoils the frame at so many milliseconds. */
function way(change: (frame: Frame, time: number) => void = () => {}): Frame[] {
  return Array.from({ length: 50 }, (_, i) => (i - 2) * 17).map((time) => {
    const at = Math.min(Math.max(time / 700, 0), 1);
    const y = 100 + 100 * soft(at);
    const frame: Frame = {
      window: 800,
      time,
      moving: at > 0 && at < 1,
      machines: 1,
      names: 1,
      machine: { x: 0, y, width: 400, height: 400 },
      name: { x: 0, y: y - 60, width: 200, height: 50 },
      boxes: [{ x: 0, y: y + 420, width: 400, height: 200 }],
      parts: [part(1, "old key", "old", 100 - 400 * soft(at)), part(2, "new key", "new", 500 - 400 * soft(at))],
      clear: 8,
      travels: [],
    };
    change(frame, time);
    return frame;
  });
}

test("a way without a fault has none", () => {
  expect(faults(way())).toEqual([]);
});

test.each<[string, string, (frame: Frame, time: number) => void]>([
  ["a machine that jumps for one frame", "the machine jumps", (frame, time) => time === 340 && (frame.machine.y += 8)],
  ["a machine that snaps at the end", "the machine jumps", (frame) => frame.moving && (frame.machine.height -= 26)],
  ["a key that jumps", "old key #1 jumps", (frame, time) => time > 170 && (frame.parts[0].x -= 40)],
  ["a key over another", "old key and new key overlap by", (frame, time) => time > 170 && time < 510 && (frame.parts[1].shows = { ...frame.parts[0].shows, width: 100 })],
  ["a second machine", "2 machines", (frame, time) => time === 340 && (frame.machines = 2)],
  ["no name", "0 names", (frame, time) => time === 340 && (frame.names = 0)],
  ["a name that comes too near", "the name is 4.0 px from the machine", (frame, time) => time === 340 && (frame.name.y += 6)],
  ["a box that comes loose", "the box is 26.0 px from the machine, and 20.0 at rest", (frame, time) => time > 300 && time < 400 && (frame.boxes[0].y += 6)],
  ["a box that is gone at once", "the box is gone at once, 400 px wide", (frame, time) => time > 340 && (frame.boxes = [])],
  ["a part that fades", "old key is see-through (0.50)", (frame, time) => time === 340 && (frame.parts[0].opacity = 0.5)],
  ["a part that goes askew", "old key goes 276 px across and 69 px down", (frame, time) => (frame.parts[0].y += 100 * soft(Math.min(Math.max(time / 700, 0), 1)))],
  ["parts that show up to the edge", "parts show up to 3 px", (frame, time) => time === 340 && (frame.clear = 3)],
])("%s is a fault", (_, says, change) => {
  expect(faults(way(change)).join("\n")).toContain(says);
});

test("a travelling sprite that jumps is a fault too, by its own clock", () => {
  const fly = (time: number, jump: number) => ({ x: time / 5 + jump, y: 0, width: 10, height: 10, time });
  expect(faults(way((frame, time) => (frame.travels = [fly(time, 0)])))).toEqual([]);
  expect(faults(way((frame, time) => (frame.travels = [fly(time, time > 340 ? 30 : 0)]))).join()).toContain("the sprite jumps");
});

test("few frames are enough for a short way, and not for a long one, where they would hide a jump", () => {
  const few = way().filter(({ time }, i) => !(i % 13) || time > 700);
  expect(few.filter(({ moving }) => moving)).toHaveLength(3);
  expect(faults(few)).toEqual(["only 3 frames show it moving, too few to tell"]);
  // A strip's change of height: a little way in 200 ms.
  const short = few.map((frame) => ({ ...frame, time: frame.time * 0.3, parts: [], machine: { ...frame.machine, y: 100, height: 400 - (frame.machine.y - 100) * 0.05 }, name: { ...frame.name, y: 40 }, boxes: [] }));
  expect(faults(short)).toEqual([]);
});

test("a way on which nothing moves can't pass", () => {
  expect(faults(way((frame) => (frame.moving = false)))).toEqual(["it doesn't move"]);
});

test("a setting without which nothing is for sale is named", () => {
  const all = { STRIPE_SECRET_KEY: "a", STRIPE_WEBHOOK_SECRET: "a", STRIPE_PRICE_ID: "a", STRIPE_PRICE_ID_30: "a", STRIPE_PRICE_ID_100: "a", BETTER_AUTH_SECRET: "a" };
  expect(lacksToSell(all)).toEqual([]);
  expect(lacksToSell({ ...all, STRIPE_WEBHOOK_SECRET: "", STRIPE_PRICE_ID_30: undefined })).toEqual(["STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_ID_30"]);
  expect(lacksToSell({ ...all, RESEND_API_KEY: "a" })).toEqual(["EMAIL_FROM"]);
});

test("a document that no step asked for ends the way, and one that a step opens doesn't", async () => {
  const events = new EventEmitter();
  const load = async () => void events.emit("domcontentloaded");
  const loads = watchLoads({ on: events.on.bind(events), goto: load } as unknown as Parameters<typeof watchLoads>[0], "390 px in webkit");
  await loads.open("/");
  await loads.during("load the link", () => loads.open("/link"));
  await loads.during("Back", async () => {});
  await expect(loads.during("a photo", load)).rejects.toThrow("a photo at 390 px in webkit: the page reloaded");
  await loads.open("/");
  // What a reload takes away makes the step's own wait fail too.
  await expect(loads.during("Back", () => load().then(() => Promise.reject(new Error("Timeout"))))).rejects.toThrow("the page reloaded");
  await loads.open("/");
  await expect(loads.during("Back", () => Promise.reject(new Error("private")))).rejects.toThrow("Back at 390 px in webkit: an error (Error)");
});
