import { expect, test } from "vitest";
import { type Answer, nextStage, type Stage } from "./move";

/** Every stage from there on, with the answer coming in at `at`. Ends at rest, or where it waits. */
function way(from: Stage, answer?: Answer, at: Stage = from): (Stage | undefined)[] {
  const stages: (Stage | undefined)[] = [from];
  let known = false;
  for (let stage: Stage | undefined = from; stage && stages.length < 20; ) {
    known ||= stage === at;
    const next = nextStage(stage, known ? answer : undefined);
    if (next === stage) break;
    stages.push(next);
    stage = next;
  }
  return stages;
}
const SPRITE = { sprite: "data:," };
const GROWS: Stage[] = ["pressed", "blank", "opening", "waiting"];

test("without an answer the machine grows and then waits", () => {
  expect(way("pressed")).toEqual(GROWS);
});

test.each<Stage>(GROWS)("a sprite that is ready at %s shows once the machine has grown", (at) => {
  expect(way("pressed", SPRITE, at)).toEqual([...GROWS, "fall", "arrive", undefined]);
});

test("a failure ends where it started, and an early one before the machine grows", () => {
  expect(way("pressed", "failed", "waiting")).toEqual([...GROWS, "closing", undefined]);
  expect(way("pressed", "failed", "opening")).toEqual([...GROWS, "closing", undefined]);
  expect(way("pressed", "failed", "blank")).toEqual(["pressed", "blank", undefined]);
  expect(way("pressed", "failed")).toEqual(["pressed", undefined]);
});

test.each<Stage>(GROWS)("an earlier drawing that turns up at %s ends the move, so its own screen can take over", (at) => {
  expect(way("pressed", "earlier", at)).toEqual([...GROWS.slice(0, GROWS.indexOf(at) + 1), undefined]);
});

test("a new photo leads back to the machine without one", () => {
  expect(way("unturn")).toEqual(["unturn", "unarrive", "closing", undefined]);
});
