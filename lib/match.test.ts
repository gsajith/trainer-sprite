import { expect, test } from "vitest";
import { alike, rank, shortlist, type Sprite, sprites } from "./match";
import { type Answers, type Pose, POSE_QUESTIONS } from "./questions";

const pose: Pose = {
  stance: { standing: 1 },
  leftArm: { raised: 1 },
  rightArm: { down: 1 },
  facing: { front: 1 },
};
const person: Answers = { people: { "1": 1 }, build: { average: 1 }, ...pose };
const sprite = (id: string, parts: Partial<Pose> = {}, marks: Partial<Sprite> = {}): Sprite => ({
  id,
  pose: { ...pose, ...parts },
  people: "1",
  build: "average",
  character: id,
  ...marks,
});
const kneeling = { stance: { kneeling: 1 } };
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

test("poses are compared by how much their probabilities share", () => {
  expect(alike(pose, pose)).toBe(100);
  // Legs count 10 of 24, and the two share 0.6 of them.
  expect(alike(pose, { ...pose, stance: { standing: 0.6, wide: 0.4 } })).toBeCloseTo(100 - (100 * 10 * 0.4) / 24);
  expect(alike({ ...pose, stance: { standing: 0.5, wide: 0.5 } }, { ...pose, stance: { standing: 0.6, wide: 0.4 } })).toBeCloseTo(
    100 - (100 * 10 * 0.1) / 24,
  );
});

test("a mirrored pose is the same pose", () => {
  expect(alike(pose, { ...pose, leftArm: { down: 1 }, rightArm: { raised: 1 } })).toBe(100);
  expect(alike(pose, { ...pose, leftArm: { down: 1 } })).toBeCloseTo(100 - (100 * 6) / 24);
});

test("what the photo doesn't show doesn't count, but what a sprite lacks does", () => {
  const hidden = { stance: { "not visible": 1 } };
  expect(alike({ ...pose, ...hidden }, { ...pose, ...kneeling })).toBe(100);
  expect(alike(pose, { ...pose, ...hidden })).toBeCloseTo(100 - (100 * 10) / 24);
});

test("Jev's picks set the order, and pose decides among sprites it hardly considered", () => {
  const all = [sprite("unlikely", kneeling), sprite("picked", kneeling), sprite("alike"), sprite("second")];
  // 0.019 is under the 0.02 where a pick stops meaning anything.
  const picks = { picked: 0.7, second: 0.2, unlikely: 0.019, alike: 0 };
  expect(ids(rank(person, picks, all))).toEqual(["picked", "second", "alike", "unlikely"]);
});

test("one person never gets a sprite of two, however sure Jev is", () => {
  const all = [sprite("pair", {}, { people: "2" }), sprite("one", kneeling)];
  expect(ids(rank(person, { pair: 1 }, all))).toEqual(["one"]);
  expect(ids(shortlist(person, all))).toEqual(["one"]);
});

test.each(["2", "more"])("a photo of %s people gets the sprites of two first, whatever their build", (people) => {
  const all = [sprite("one"), sprite("pair", kneeling, { people: "2", build: "broad" })];
  const photo = { ...person, people: { "1": 0.3, [people]: 0.7 } };
  expect(ids(rank(photo, { one: 1 }, all))).toEqual(["pair", "one"]);
  expect(ids(shortlist(photo, all))).toEqual(["pair", "one"]);
});

const builds = [
  sprite("average"),
  sprite("broad", {}, { build: "broad" }),
  sprite("child", kneeling, { build: "child" }),
  sprite("child in pose", {}, { build: "child" }),
];

test.each([
  ["child", ["child in pose", "child", "average", "broad"]],
  ["average", ["average", "broad", "child in pose", "child"]],
  ["broad", ["broad", "average", "child in pose", "child"]],
])("a photo of a person whose build is %s gets that build first, then the next closest", (build, order) => {
  const photo = { ...person, build: { [build]: 0.6, other: 0.4 } };
  expect(ids(rank(photo, {}, builds))).toEqual(order);
  expect(ids(shortlist(photo, builds))).toEqual(order);
});

test("Jev's picks order the sprites of one build, and can't lift another build over them", () => {
  const matches = rank({ ...person, build: { child: 1 } }, { average: 0.9, child: 0.1 }, builds);
  expect(ids(matches)).toEqual(["child", "child in pose", "average", "broad"]);
  expect(matches.map(({ reasons }) => reasons[0])).toEqual([
    "Child",
    "Child",
    "Average build, the next closest",
    "Broad build, the next closest",
  ]);
});

test("only the best pose of a character stays, before the shortlist is cut too", () => {
  const poses = Array.from({ length: 20 }, (_, i) => sprite(`pose ${i}`, {}, { character: "same" }));
  const others = Array.from({ length: 16 }, (_, i) => sprite(`other ${i}`, kneeling));
  expect(ids(rank(person, { "pose 7": 0.6, "pose 3": 0.3 }, poses))).toEqual(["pose 7"]);
  expect(ids(shortlist(person, [...poses, ...others]))).toEqual(["pose 0", ...ids(others.slice(0, 14))]);
});

test("reasons name only what both share", () => {
  const [match] = rank(person, {}, [sprite("a", { ...kneeling, rightArm: { out: 1 } })]);
  expect(match.reasons).toEqual(["Average build", "Arm raised", "Facing forward"]);
});

test("every sprite has an answer to every pose question, and the marks by eye", () => {
  const all = sprites();
  expect(all).toHaveLength(101);
  for (const { id, pose } of all)
    for (const part of Object.keys(POSE_QUESTIONS) as (keyof Pose)[]) {
      const sum = Object.values(pose[part]).reduce((total, p) => total + p, 0);
      expect(sum, `${id} ${part}`).toBeCloseTo(1, 1);
    }
  const marked = (test: (sprite: Sprite) => boolean) => ids(all.filter(test)).sort();
  expect(marked(({ people }) => people === "2")).toEqual(["2.0", "8.0", "8.4", "9.1", "9.2"]);
  expect(marked(({ build }) => build === "child")).toEqual(["0.2", "0.4", "0.5", "1.6", "1.7", "2.0"]);
  expect(marked(({ build }) => build === "broad")).toHaveLength(12);
  expect(marked(({ character }) => character === "4.5")).toEqual(["4.5", "4.6", "4.7"]);
});
