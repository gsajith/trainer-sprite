// The one way from a photo to a sprite on the site (ADR 0001). Callers see the finished sprite and what it cost,
// never a model or a raw picture.
import { setTimeout as sleep } from "node:timers/promises";
import { hasBasics } from "./access";
import { ADULT, draw, type Drawn, MOST_COST, MOST_LARGE_COST, type People as Counted } from "./draw";
import { CANVASES, fakeSprite, type Shape } from "./fake-sprite";
import { canFingerprint } from "./fingerprint";
import { finish, FinishBusy } from "./finish";
import { groupsOn } from "./groups";
import { top } from "./match";
import { drawingPictures } from "./match-store";
import { findMatches, lookAt } from "./matcher";
import type { People } from "./photo-check";
import { SafeError } from "./safe-error";
import type { SpriteProblem } from "./sprite-api";

export type Kind = "front";
/** The cost is in dollars, and a sprite that didn't work out can have one too. Both pictures are PNGs. */
export type Made = { cost: number } & ({ sprite: Buffer; scaled: Buffer } | { problem: SpriteProblem; /** For a failure. The drawing itself, unless said. */ at?: FailedStep });
/** Where a drawing can fail: matching the person, drawing the raw image, or the finish step. */
export type FailedStep = "match" | "drawing" | "finish";
/**
 * The photo is a JPEG that checkedPhoto made. `people` is the check's count of those the photo is about, and all of
 * them are drawn. With group sprites off one is, whatever the count, whom the route has cut out of a photo of several.
 */
export type Generator = (photo: Buffer, kind: Kind, people: People) => Promise<Made>;

/** Undefined while this server can't make sprites. */
export function siteGenerator(): Generator | undefined {
  if (!canFingerprint() || !hasBasics()) return undefined;
  if (process.env.NODE_ENV !== "production" && process.env.SPRITE_FAKE) return fakeGenerator;
  // The address is where the Python functions are, and Vercel sets it. Vercel also gives every deployment a token of its own that the gateway takes too. Only the key that was set on purpose counts.
  return process.env.AI_GATEWAY_TOKEN && process.env.VERCEL_PROJECT_PRODUCTION_URL ? hostedGenerator : undefined;
}

/** Dollars for each question to Jev about a photo, from docs/cost-log.md: the match's two at the price from 2027-01-01, rounded up. */
const LOOK_COST = 0.00025;

/** Dollars. No drawing of one to four people costs more, whatever happens to it. */
export const MOST_SPRITE_COST = 2 * LOOK_COST + MOST_COST;
/** The same for five or more. A group isn't matched, so the two questions aren't asked, but what is held allows for them too. */
export const MOST_LARGE_SPRITE_COST = 2 * LOOK_COST + MOST_LARGE_COST;

/** How many people the sprite of such a photo shows. */
const drawnPeople = (people: People) => (groupsOn() ? people : "1");

/** Dollars. The most the drawing of a photo with so many people can cost. */
export const mostFor = (people: People) => (drawnPeople(people) === "more" ? MOST_LARGE_SPRITE_COST : MOST_SPRITE_COST);

/** The hosted image model and the finish step. Every failure is a problem with its cost, never an error. */
export const hostedGenerator: Generator = async (photo, _, people) => {
  const count = drawnPeople(people);
  if (count !== "1") return hostedGroup(photo, count === "more" ? count : (Number(count) as Counted));
  const picture = { format: "jpeg", base64: photo.toString("base64") } as const;
  let cost = LOOK_COST;
  let step: FailedStep = "match";
  try {
    const seen = await lookAt(picture);
    if (top(seen.people) === "0") return { problem: "refused", cost }; // the check found somebody, so this is rare
    // Somebody can walk by in the back, or stand close to the one who was cut out. One is drawn, so no sprite of two may match.
    const answers = { ...seen, people: { "1": 1 } };

    cost += LOOK_COST;
    const [best] = await findMatches(picture, answers);
    step = "drawing";
    const drawn = await draw(photo, await drawingPictures(best.id));
    cost += drawn.cost;
    step = "finish";
    return await finished(drawn, 1, cost);
  } catch (error) {
    return failed(error, cost, step);
  }
};

/** Everybody in one sprite. The size guide of a group is always the same, so there is nothing to match. */
async function hostedGroup(photo: Buffer, people: Counted | "more"): Promise<Made> {
  let cost = 0;
  let step: FailedStep = "drawing";
  try {
    const drawn = await draw(photo, await drawingPictures(ADULT), people);
    cost = drawn.cost;
    step = "finish";
    // The drawing step counts five or more, and can count too few. Under five the finish step would clean the picture as a small group's, which has room for fewer figures.
    const count = people !== "more" ? people : Math.max(5, ("people" in drawn && drawn.people) || 0);
    return await finished(drawn, count, cost);
  } catch (error) {
    return failed(error, cost, step);
  }
}

/** The finish step for a drawing of so many people. */
async function finished(drawn: Drawn, people: number, cost: number): Promise<Made> {
  if ("problem" in drawn) return { problem: drawn.problem, cost };
  // The raw picture is paid for, so a busy finish step gets one more try.
  const { sprite, scaled } = await finish(drawn.raw, people).catch((error) => {
    if (error instanceof FinishBusy) return finish(drawn.raw, people);
    throw error;
  });
  return { sprite, scaled, cost };
}

function failed(error: unknown, cost: number, at: FailedStep): Made {
  // Other errors can quote a setting that was pasted in wrongly, so only their kind is logged.
  console.error("sprite failed:", error instanceof SafeError ? error.message : error instanceof Error ? error.name : "unknown");
  return { problem: "failed", cost, at };
}

const PROBLEMS: SpriteProblem[] = ["refused", "failed"];

/** What the fake generator draws for each count, unless SPRITE_FAKE names a shape. */
const FAKES: Record<People, Shape> = { "1": "person", "2": "square", "3": "square", "4": "wide", more: "large-wide" };

/** For tests and local work: plain figures at no cost, one or a group as the hosted one would, after 10 seconds with SPRITE_FAKE=slow, the shape SPRITE_FAKE names, or the problem it names. */
export const fakeGenerator: Generator = async (_photo, _kind, people) => {
  const problem = PROBLEMS.find((name) => name === process.env.SPRITE_FAKE);
  if (problem) return { problem, cost: 0 };
  if (process.env.SPRITE_FAKE === "slow") await sleep(10_000);
  const shapes = Object.keys(CANVASES) as Shape[];
  return { ...(await fakeSprite(shapes.find((name) => name === process.env.SPRITE_FAKE) ?? FAKES[drawnPeople(people)])), cost: 0 };
};
