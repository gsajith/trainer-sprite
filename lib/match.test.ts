import { expect, test } from "vitest";
import { type Answers, rank, type Trainer, trainers } from "./match";

const answers: Answers = {
  hair: { short: 0.6, long: 0.4 },
  hat: { none: 0.1, cap: 0.9 },
  glasses: { yes: 1, no: 0 },
  beard: { yes: 0, no: 1 },
  build: { average: 1 },
  pose: { "hand raised": 1 },
};
const twin: Trainer["tags"] = {
  hair: "short",
  hat: "cap",
  glasses: "yes",
  beard: "no",
  build: "average",
  pose: "hand raised",
};

test("the score adds up Jev's probabilities, not only its top labels", () => {
  const [first, second, third] = rank(answers, [
    { id: "bald", tags: { ...twin, hair: "bald" } },
    { id: "long", tags: { ...twin, hair: "long" } },
    { id: "short", tags: twin },
  ]);
  // 25 for hair and hat, 15 for glasses and beard, 10 for build and pose.
  expect([first.id, first.score]).toEqual(["short", expect.closeTo(25 * 0.6 + 25 * 0.9 + 50)]);
  expect([second.id, second.score]).toEqual(["long", expect.closeTo(25 * 0.4 + 25 * 0.9 + 50)]);
  expect([third.id, third.score]).toEqual(["bald", expect.closeTo(25 * 0.9 + 50)]);
});

test("a trait with no tag neither helps nor hurts", () => {
  const sure: Answers = { ...answers, hair: { short: 1 }, hat: { cap: 1 } };
  const [known, unknown] = rank(sure, [
    { id: "known", tags: twin },
    { id: "unknown", tags: { ...twin, pose: undefined } },
  ]);
  expect([known.score, unknown.score]).toEqual([100, 100]);
});

test("reasons name only what both share, and what they have before what they lack", () => {
  const [match] = rank(answers, [{ id: "a", tags: { ...twin, hair: "long", pose: "arm out" } }]);
  expect(match.reasons).toEqual(["Cap", "Glasses", "Average build", "No beard"]);
});

test("ties keep the order of the tag table", () => {
  const ids = ["b", "a", "c"];
  expect(rank(answers, ids.map((id) => ({ id, tags: twin }))).map(({ id }) => id)).toEqual(ids);
});

test("reads every trainer from the tag table, with the defaults filled in", () => {
  const all = new Map(trainers().map(({ id, tags }) => [id, tags]));
  expect(all.size).toBe(101);
  expect(all.get("9.3")).toEqual({
    hair: "short",
    hat: "cap",
    glasses: "no",
    beard: "no",
    build: "average",
    pose: "arms at sides",
  });
  expect(all.get("0.7")?.pose).toBe("crouching, kneeling or sitting");
  // Left out for being a child, which says nothing about the pose.
  expect(all.get("0.2")).toMatchObject({ build: "child", pose: undefined });
});
