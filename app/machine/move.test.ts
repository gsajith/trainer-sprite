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
const GROWS: Stage[] = ["asked", "pressed", "blank", "opening", "waiting"];

test("without an answer the machine grows and then waits", () => {
  expect(way("asked")).toEqual(GROWS);
});

test.each<Stage>(GROWS)("a sprite that is ready at %s shows once the machine has grown", (at) => {
  expect(way("asked", SPRITE, at)).toEqual([...GROWS, "fall", "arrive", undefined]);
});

test("a failure ends where it started, and an early one before the machine grows", () => {
  expect(way("asked", "none", "waiting")).toEqual([...GROWS, "closing", undefined]);
  expect(way("asked", "none", "opening")).toEqual([...GROWS, "closing", undefined]);
  expect(way("asked", "none", "blank")).toEqual(["asked", "pressed", "blank", "back", undefined]);
  expect(way("asked", "none", "pressed")).toEqual(["asked", "pressed", undefined]);
  expect(way("asked", "none")).toEqual(["asked", undefined]); // the coin never went in
});

test("a new photo leads back to the machine without one", () => {
  expect(way("unturn")).toEqual(["unturn", "unarrive", undefined]);
});
