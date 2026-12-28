// The one way from a photo to a sprite on the site (ADR 0001). Callers see the finished sprite and what it cost,
// never a model or a raw picture.
import { setTimeout as sleep } from "node:timers/promises";
import { isSetUp } from "./access";
import { draw, MOST_COST } from "./draw";
import { CANVASES, fakeSprite, type Shape } from "./fake-sprite";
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
 * The photo is a JPEG that checkedPhoto made. `people` is the check's count of those the photo is about. No
 * generator uses the count yet. With group sprites off the route cuts one person out of a photo of several.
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

/** For tests and local work: a plain figure at no cost, after 10 seconds with SPRITE_FAKE=slow, a group with the name of its shape, or the problem it names. */
export const fakeGenerator: Generator = async () => {
  const problem = PROBLEMS.find((name) => name === process.env.SPRITE_FAKE);
  if (problem) return { problem, cost: 0 };
  if (process.env.SPRITE_FAKE === "slow") await sleep(10_000);
  const shapes = Object.keys(CANVASES) as Shape[];
  return { ...(await fakeSprite(shapes.find((name) => name === process.env.SPRITE_FAKE) ?? "person")), cost: 0 };
};
