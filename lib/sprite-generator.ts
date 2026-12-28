// The one way from a photo to a sprite on the site (ADR 0001). Callers see the finished sprite and what it cost,
// never a model or a raw picture.
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { isSetUp } from "./access";
import { draw, MOST_COST } from "./draw";
import { canFingerprint } from "./fingerprint";
import { finish, FinishBusy } from "./finish";
import { top } from "./match";
import { drawingPictures } from "./match-store";
import { findMatches, lookAt } from "./matcher";
import type { People } from "./photo-check";
import { SafeError } from "./safe-error";
import type { SpriteProblem } from "./sprite-api";

export type Kind = "front";
/** The cost is in dollars, and a sprite that didn't work out can have one too. Both pictures are PNGs. */
export type Made = { cost: number } & ({ sprite: Buffer; scaled: Buffer } | { problem: SpriteProblem });
/**
 * The photo is a JPEG that checkedPhoto made. `people` is the check's count of those the photo is about. The route still
 * cuts one person out of a photo of several, so no generator uses the count yet.
 */
export type Generator = (photo: Buffer, kind: Kind, people: People) => Promise<Made>;

/** Undefined while this server can't make sprites. */
export function siteGenerator(): Generator | undefined {
  if (!canFingerprint()) return undefined;
  if (process.env.NODE_ENV !== "production" && process.env.SPRITE_FAKE) return fakeGenerator;
  // The address is where the Python functions are, and Vercel sets it. Vercel also gives every deployment a token of its own that the gateway takes too. Only the key that was set on purpose counts.
  return isSetUp() && process.env.AI_GATEWAY_TOKEN && process.env.VERCEL_PROJECT_PRODUCTION_URL ? hostedGenerator : undefined;
}

/** Dollars for each question to Jev about a photo, from docs/cost-log.md: the match's two at the price from 2027-01-01, rounded up. */
const LOOK_COST = 0.00025;

/** Dollars. No drawing costs more, whatever happens to it. */
export const MOST_SPRITE_COST = 2 * LOOK_COST + MOST_COST;

/** The hosted image model and the finish step. Every failure is a problem with its cost, never an error. */
export const hostedGenerator: Generator = async (photo) => {
  const picture = { format: "jpeg", base64: photo.toString("base64") } as const;
  let cost = LOOK_COST;
  try {
    const seen = await lookAt(picture);
    if (top(seen.people) === "0") return { problem: "refused", cost }; // the check found somebody, so this is rare
    // The visitor went on with a photo of several, or somebody walks by in the back. One is drawn, so no sprite of two may match.
    const answers = { ...seen, people: { "1": 1 } };

    cost += LOOK_COST;
    const [best] = await findMatches(picture, answers);
    const drawn = await draw(photo, await drawingPictures(best.id));
    cost += drawn.cost;
    if ("problem" in drawn) return { problem: drawn.problem, cost };

    // The raw picture is paid for, so a busy finish step gets one more try.
    const { sprite, scaled } = await finish(drawn.raw).catch((error) => {
      if (error instanceof FinishBusy) return finish(drawn.raw);
      throw error;
    });
    return { sprite, scaled, cost };
  } catch (error) {
    // Other errors can quote a setting that was pasted in wrongly, so only their kind is logged.
    console.error("sprite failed:", error instanceof SafeError ? error.message : error instanceof Error ? error.name : "unknown");
    return { problem: "failed", cost };
  }
};

const PROBLEMS: SpriteProblem[] = ["refused", "failed"];

/** For tests and local work: a plain figure at no cost, after 10 seconds with SPRITE_FAKE=slow, or the problem it names. */
export const fakeGenerator: Generator = async () => {
  const problem = PROBLEMS.find((name) => name === process.env.SPRITE_FAKE);
  if (problem) return { problem, cost: 0 };
  if (process.env.SPRITE_FAKE === "slow") await sleep(10_000);
  // Left, top, width and height of each part, on an 80 by 80 canvas.
  const parts: [string, number, number, number, number][] = [
    ["#3b2a20", 30, 2, 20, 9], ["#c98f68", 31, 11, 18, 10], ["#2f5d8a", 28, 21, 24, 27], ["#c98f68", 23, 22, 5, 24],
    ["#c98f68", 52, 22, 5, 24], ["#33363d", 30, 48, 8, 24], ["#33363d", 42, 48, 8, 24], ["#7a2e2e", 28, 72, 10, 6], ["#7a2e2e", 42, 72, 10, 6],
  ];
  const rects = parts.map(([fill, x, y, width, height]) => `<rect fill="${fill}" x="${x}" y="${y}" width="${width}" height="${height}"/>`);
  const figure = (side: number, box: string) =>
    sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="${box}" shape-rendering="crispEdges">${rects.join("")}</svg>`)).png().toBuffer();
  // As the finish step's scaled copy: 12 times the size in the middle of 1024 pixels.
  const margin = 32 / 12;
  return { sprite: await figure(80, "0 0 80 80"), scaled: await figure(1024, `${-margin} ${-margin} ${1024 / 12} ${1024 / 12}`), cost: 0 };
};
