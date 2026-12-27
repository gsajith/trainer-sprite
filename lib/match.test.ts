import { expect, test } from "vitest";
import { type Answers, QUESTIONS, rank, type Trainer, trainers } from "./match";

const answers: Answers = {
  hair: { short: 0.6, long: 0.4 },
  hat: { none: 0.1, cap: 0.9 },
  glasses: { yes: 1, no: 0 },
  beard: { yes: 0, no: 1 },
  build: { average: 1 },
  pose: { "arm out": 0.45, "hand raised": 0.4, "arms at sides": 0.15 },
  people: { "1": 0.9, "2": 0.1 },
  extras: { none: 0.75, "large prop": 0.25 },
};
const twin: Trainer["tags"] = {
  hair: "short",
  hat: "cap",
  glasses: "yes",
  beard: "no",
  build: "average",
  pose: "arm out",
  people: "1",
  extras: "none",
};
// 22 each for hair, hat and pose, 13 each for glasses and beard, 8 for build.
const twinScore = 22 * 0.6 + 22 * 0.9 + 22 * 0.45 + 13 + 13 + 8;
const ids = (matches: { id: string }[]) => matches.map(({ id }) => id);

test("the score adds up Jev's probabilities, not only its top labels", () => {
  const matches = rank(answers, [
    { id: "bald", tags: { ...twin, hair: "bald" } },
    { id: "long", tags: { ...twin, hair: "long" } },
    { id: "short", tags: twin },
  ]);
  expect(matches.map(({ id, score }) => [id, score])).toEqual([
    ["short", expect.closeTo(twinScore)],
    ["long", expect.closeTo(twinScore - 22 * 0.2)],
    ["bald", expect.closeTo(twinScore - 22 * 0.6)],
  ]);
});

test("the wrong pose costs as much as the wrong hat", () => {
  const sure: Answers = { ...answers, hat: { cap: 1 }, pose: { "arm out": 1 } };
  const [hat, pose] = rank(sure, [
    { id: "hat", tags: { ...twin, hat: "none" } },
    { id: "pose", tags: { ...twin, pose: "arms folded" } },
  ]);
  expect(hat.score).toBeCloseTo(pose.score);
});

test("a photo of one person never gets a sprite of two, even with nothing else to show", () => {
  const pair = { id: "pair", tags: { ...twin, people: "2" } };
  expect(ids(rank(answers, [pair, { id: "one", tags: { ...twin, hair: "bald" } }]))).toEqual(["one"]);
  expect(rank(answers, [pair])).toEqual([]);
});

test.each(["2", "more"])("a photo of %s people gets the sprites of two first", (people) => {
  const matches = rank({ ...answers, people: { "1": 0.3, [people]: 0.7 } }, [
    { id: "one", tags: twin },
    { id: "pair", tags: { ...twin, hair: "bald", people: "2" } },
  ]);
  expect(ids(matches)).toEqual(["pair", "one"]);
});

test("a vehicle or large prop costs 20 points, less the likelier the photo has one too", () => {
  const [plain, guitar, bike] = rank(answers, [
    { id: "bike", tags: { ...twin, extras: "vehicle" } },
    { id: "guitar", tags: { ...twin, extras: "large prop" } },
    { id: "plain", tags: twin },
  ]);
  expect([plain.id, plain.score]).toEqual(["plain", expect.closeTo(twinScore)]);
  expect([guitar.id, guitar.score]).toEqual(["guitar", expect.closeTo(twinScore - 20 * 0.75)]);
  expect([bike.id, bike.score]).toEqual(["bike", expect.closeTo(twinScore - 20)]);
});

test("reasons name only what both share, and what they have before what they lack", () => {
  const [match] = rank(answers, [{ id: "a", tags: { ...twin, hair: "long" } }]);
  // The pose is Jev's best answer at 0.45, and still counts as matched.
  expect(match.reasons).toEqual(["Cap", "Glasses", "Average build", "Arm out", "No beard"]);
});

test("ties keep the order of the tag table", () => {
  expect(ids(rank(answers, ["b", "a", "c"].map((id) => ({ id, tags: twin }))))).toEqual(["b", "a", "c"]);
});

test("reads every trainer from the tag table, and every tag is one Jev can answer", () => {
  const all = new Map(trainers().map(({ id, tags }) => [id, tags]));
  expect(all.size).toBe(101);
  expect(all.get("9.3")).toEqual({
    hair: "short",
    hat: "cap",
    glasses: "no",
    beard: "no",
    build: "average",
    pose: "arms at sides",
    people: "1",
    extras: "none",
  });
  // Left out for its pose, and left out for being a child, which isn't one.
  expect(all.get("0.7")?.pose).toBe("crouching, kneeling or sitting");
  expect(all.get("0.2")).toMatchObject({ build: "child", pose: "action pose or wide stance" });
  expect([...all].filter(([, { people }]) => people === "2").map(([id]) => id).sort()).toEqual(
    ["2.0", "8.0", "8.4", "9.1", "9.2"],
  );
  for (const [id, tags] of all)
    for (const trait of ["hair", "hat", "build", "pose", "people", "extras"] as const)
      expect(Object.keys(QUESTIONS[trait].criteria), `${id} ${trait}`).toContain(tags[trait]);
});
