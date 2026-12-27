import { expect, test } from "vitest";
import { alike, rank, shortlist, type Sprite, sprites } from "./match";
import { QUESTIONS, type Traits } from "./questions";

const person: Traits = {
  people: { "1": 1 },
  hair: { short: 1 },
  hat: { cap: 1 },
  hatColour: { red: 1 },
  glasses: { yes: 1 },
  beard: { no: 1 },
  build: { average: 1 },
  topColour: { blue: 1 },
  bottomColour: { grey: 1 },
  stance: { standing: 1 },
  leftArm: { raised: 1 },
  rightArm: { down: 1 },
  facing: { front: 1 },
  gloves: { no: 1 },
  extras: { none: 1 },
};
const sprite = (id: string, traits: Partial<Traits> = {}, marks: Partial<Sprite> = {}): Sprite => ({
  id,
  traits: { ...person, ...traits },
  people: "1",
  extras: "none",
  build: "average",
  character: id,
  ...marks,
});
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

test("traits are compared by how much their probabilities share", () => {
  expect(alike(person, sprite("same"))).toBe(100);
  // Hair counts 14 of 100, and the two share 0.6 of it.
  expect(alike(person, sprite("a", { hair: { short: 0.6, long: 0.4 } }))).toBeCloseTo(100 - 14 * 0.4);
  expect(alike({ ...person, hair: { short: 0.5, long: 0.5 } }, sprite("a", { hair: { short: 0.6, long: 0.4 } }))).toBeCloseTo(
    100 - 14 * 0.1,
  );
});

test("a mirrored pose is the same pose", () => {
  expect(alike(person, sprite("mirrored", { leftArm: { down: 1 }, rightArm: { raised: 1 } }))).toBe(100);
  expect(alike(person, sprite("both down", { leftArm: { down: 1 } }))).toBeCloseTo(100 - 6);
});

test("what the photo doesn't show doesn't count, but what a sprite lacks does", () => {
  const portrait: Traits = { ...person, stance: { "not visible": 1 }, bottomColour: { "not visible": 1 } };
  expect(alike(portrait, sprite("kneeling", { stance: { kneeling: 1 }, bottomColour: { red: 1 } }))).toBe(100);
  expect(alike(person, sprite("no legs", { stance: { "not visible": 1 } }))).toBeCloseTo(90);
});

test("Jev's picks set the order, and the traits decide among sprites it hardly considered", () => {
  const all = [
    sprite("unlikely", { hair: { bald: 1 } }),
    sprite("picked", { hair: { bald: 1 }, hat: { none: 1 } }),
    sprite("alike"),
    sprite("second", { hat: { none: 1 } }),
  ];
  // 0.019 is under the 0.02 where a pick stops meaning anything.
  const picks = { picked: 0.7, second: 0.2, unlikely: 0.019, alike: 0 };
  expect(ids(rank(person, picks, all))).toEqual(["picked", "second", "alike", "unlikely"]);
});

test("one person never gets a sprite of two, however sure Jev is", () => {
  const pair = sprite("pair", {}, { people: "2" });
  const all = [pair, sprite("one", { hair: { bald: 1 } })];
  expect(ids(rank(person, { pair: 1 }, all))).toEqual(["one"]);
  expect(ids(shortlist(person, all))).toEqual(["one"]);
});

test.each(["2", "more"])("a photo of %s people gets the sprites of two first", (people) => {
  const all = [sprite("one"), sprite("pair", { hair: { bald: 1 } }, { people: "2" })];
  const photo = { ...person, people: { "1": 0.3, [people]: 0.7 } };
  expect(ids(rank(photo, { one: 1 }, all))).toEqual(["pair", "one"]);
  expect(ids(shortlist(photo, all))).toEqual(["pair", "one"]);
});

test("a large prop counts against a sprite unless the photo has one too", () => {
  const all = [sprite("guitar", {}, { extras: "large prop" }), sprite("plain", { gloves: { yes: 1 } })];
  const picks = { guitar: 0.5, plain: 0.3 };
  expect(rank(person, picks, all)).toMatchObject([
    { id: "plain", pick: 0.3 },
    { id: "guitar", pick: 0.25, alike: 80 },
  ]);
  const withGuitar = { ...person, extras: { "large prop": 1 } };
  expect(rank(withGuitar, picks, all)).toMatchObject([{ id: "guitar", pick: 0.5, alike: 100 }, { id: "plain" }]);
});

test("only the best pose of a character stays, before the shortlist is cut too", () => {
  const poses = Array.from({ length: 20 }, (_, i) => sprite(`pose ${i}`, {}, { character: "same" }));
  const others = Array.from({ length: 16 }, (_, i) => sprite(`other ${i}`, { hair: { bald: 1 } }));
  expect(ids(rank(person, { "pose 7": 0.6, "pose 3": 0.3 }, poses))).toEqual(["pose 7"]);
  expect(ids(shortlist(person, [...poses, ...others]))).toEqual(["pose 0", ...ids(others.slice(0, 14))]);
});

test("a photo asked only about its pose is matched on pose alone", () => {
  const { people, build, stance, leftArm, rightArm, facing } = person;
  const pose = { people, build, stance, leftArm, rightArm, facing };
  const dressedApart = sprite("dressed apart", { hair: { bald: 1 }, topColour: { red: 1 } }, { extras: "large prop" });
  // Stance counts 10 of the 24 points that pose has.
  const kneeling = sprite("kneeling", { stance: { kneeling: 1 } });
  const pair = sprite("pair", {}, { people: "2" });
  const matches = rank(pose, { "dressed apart": 0.5, kneeling: 0.4, pair: 0.1 }, [kneeling, pair, dressedApart]);
  expect(matches).toMatchObject([
    { id: "dressed apart", pick: 0.5, alike: 100 },
    { id: "kneeling", pick: 0.4, alike: expect.closeTo((100 * 14) / 24) },
  ]);
  expect(matches[0].reasons).toEqual(["Average build", "Arm raised", "Arm down", "Standing", "Facing forward"]);
});

const poseOf = ({ people, build, stance, leftArm, rightArm, facing }: Traits) => ({ people, build, stance, leftArm, rightArm, facing });
const builds = [
  sprite("average"),
  sprite("broad", {}, { build: "broad" }),
  sprite("child", { stance: { kneeling: 1 } }, { build: "child" }),
  sprite("child in pose", {}, { build: "child" }),
];

test.each([
  ["child", ["child in pose", "child", "average", "broad"]],
  ["average", ["average", "broad", "child in pose", "child"]],
  ["broad", ["broad", "average", "child in pose", "child"]],
])("matched on pose, a photo of a %s build gets that build first, then the next closest", (build, order) => {
  const photo = poseOf({ ...person, build: { [build]: 0.6, other: 0.4 } });
  expect(ids(rank(photo, {}, builds))).toEqual(order);
  expect(ids(shortlist(photo, builds))).toEqual(order);
  // The build is a rule, so it isn't in the score too.
  expect(rank(photo, {}, builds)[0].alike).toBe(100);
});

test("Jev's picks order the sprites of one build, and can't lift another build over them", () => {
  const matches = rank(poseOf({ ...person, build: { child: 1 } }), { average: 0.9, child: 0.1 }, builds);
  expect(ids(matches)).toEqual(["child", "child in pose", "average", "broad"]);
  expect(matches.map(({ reasons }) => reasons[0])).toEqual([
    "Child",
    "Child",
    "Average build, the next closest",
    "Broad build, the next closest",
  ]);
});

test("the number of people still comes before build", () => {
  const all = [sprite("one"), sprite("pair", {}, { people: "2", build: "broad" })];
  expect(ids(rank(poseOf({ ...person, people: { "2": 1 } }), {}, all))).toEqual(["pair", "one"]);
});

test("matched on the whole look, build doesn't come first", () => {
  expect(rank({ ...person, build: { child: 1 } }, { broad: 0.9 }, builds)[0].id).toBe("broad");
});

test("reasons name only what both share, what they have before what they lack", () => {
  const [match] = rank(person, {}, [sprite("a", { hair: { long: 1 }, topColour: { red: 1 } })]);
  expect(match.reasons).toEqual(["Cap", "Glasses", "Arm raised", "Arm down", "Grey bottoms", "No beard"]);
});

test("every sprite has an answer to every question, and the marks by eye", () => {
  const all = sprites();
  expect(all).toHaveLength(101);
  for (const { id, traits } of all)
    for (const trait of Object.keys(QUESTIONS) as (keyof Traits)[]) {
      const values = Object.values(traits[trait]);
      expect(values.reduce((sum, p) => sum + p, 0), `${id} ${trait}`).toBeCloseTo(1, 1);
    }
  const marked = (test: (sprite: Sprite) => boolean) => ids(all.filter(test)).sort();
  expect(marked(({ people }) => people === "2")).toEqual(["2.0", "8.0", "8.4", "9.1", "9.2"]);
  expect(marked(({ build }) => build === "child")).toEqual(["0.2", "0.4", "0.5", "1.6", "1.7", "2.0"]);
  expect(marked(({ build }) => build === "broad")).toHaveLength(12);
  expect(marked(({ character }) => character === "4.5")).toEqual(["4.5", "4.6", "4.7"]);
});
