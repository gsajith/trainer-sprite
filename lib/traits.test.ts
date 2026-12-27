import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { figureSize } from "./figure-size";
import type { Box } from "./jev";
import type { Answers } from "./questions";
import { ALL_QUESTIONS, TRAIT_QUESTIONS } from "./trait-questions";
import { flags, headsHigh, promptLines, readTraits, type Traits } from "./traits";

const box = (top: number, bottom: number): Box => ({ top, bottom, left: 0.4, right: 0.6 });

/** A made-up person: plain clothes, standing, all in the picture, 6 heads tall. */
const plain: Traits = {
  chosen: {
    people: "1",
    build: "average",
    stance: "standing",
    leftArm: "down",
    rightArm: "on hip",
    facing: "front",
    slim: "slim",
    head: "straight",
    lowest: "feet",
    headTop: "inside",
    hairColours: "one",
    topColours: "one",
    bottomColours: "one",
    onHead: "no",
    onFace: "no",
    carried: "no",
    hairLength: "short",
    hairVolume: "flat",
    topShape: "loose",
    bottomShape: "shorts",
    footwear: "bulky",
    subject: "middle",
    light: "normal",
    skin: "3",
    camera: "level",
  },
  headBox: box(0.2, 0.3),
  bodyBox: box(0.2, 0.8),
  target: { rows: 75, headsHigh: 4.06 },
};
const person = (chosen: Partial<Traits["chosen"]>): Traits => ({ ...plain, chosen: { ...plain.chosen, ...chosen } });

const jev = vi.fn<typeof fetch>();
type Asked = { state: Record<string, string>; assets: object; questions: object };
const asked = () => JSON.parse(String(jev.mock.calls[0][1]?.body)) as Asked;

beforeEach(() => {
  vi.stubGlobal("fetch", jev);
  // Jev, 60% sure of what it sees in the made-up person.
  jev.mockReset().mockImplementation(async (_, init) => {
    const { questions } = JSON.parse(String(init?.body)) as Asked;
    const answers = Object.keys(questions).map((name) => {
      if (name === "headBox" || name === "bodyBox") return [name, { type: "box", box: plain[name] }];
      return [name, { type: "choice", probabilities: { other: 0.4, [plain.chosen[name as keyof Traits["chosen"]]]: 0.6 } }];
    });
    return Response.json({ answers: Object.fromEntries(answers) });
  });
});
afterEach(() => vi.unstubAllGlobals());

const PHOTO = { format: "jpeg", base64: "cGhvdG8=" } as const;
const match = (people: string): Answers => ({
  people: { [people]: 1 },
  build: { broad: 1 },
  stance: { sitting: 1 },
  leftArm: { out: 1 },
  rightArm: { raised: 1 },
  facing: { side: 1 },
});

test("one call reads every trait, about one person", async () => {
  expect(await readTraits(PHOTO)).toEqual(plain);
  expect(jev).toHaveBeenCalledTimes(1);
  expect(Object.keys(asked().questions)).toEqual(Object.keys(ALL_QUESTIONS));
  expect(Object.keys(asked().assets)).toHaveLength(1);
  expect(asked().state.person).toMatch(/nearest to the camera/);
});

test("the match's answers are used and not asked for again", async () => {
  const { chosen } = await readTraits(PHOTO, { answers: match("1") });
  expect(Object.keys(asked().questions)).toEqual(Object.keys(TRAIT_QUESTIONS));
  expect(chosen).toEqual({
    ...plain.chosen,
    build: "broad",
    stance: "sitting",
    leftArm: "out",
    rightArm: "raised",
    facing: "side",
  });
});

test("with more people in the photo the match may have described another one, so all is asked", async () => {
  expect(await readTraits(PHOTO, { answers: match("2") })).toEqual(plain);
  expect(Object.keys(asked().questions)).toEqual(Object.keys(ALL_QUESTIONS));
});

test("heads high is measured from the hair to the soles, whatever is held above the head", () => {
  expect(headsHigh(plain)).toBeCloseTo(6);
  expect(headsHigh({ ...plain, bodyBox: box(0.05, 0.8) })).toBeCloseTo(6);
});

test.each<Partial<Traits["chosen"]>>([
  { camera: "below" },
  { camera: "above" },
  { lowest: "shins" },
  { headTop: "cut off" },
  { stance: "sitting" },
])("heads high isn't measured when the photo can't show it: %o", (chosen) => {
  expect(headsHigh(person(chosen))).toBeNull();
  expect(promptLines(person(chosen)).join()).not.toMatch(/heads tall/);
});

test("heads high isn't measured from a head too small or a body no person has", () => {
  // A head of 0.05 can be 0.04 or 0.06, which would make this person 6.3 to 9.5 heads tall.
  expect(headsHigh({ ...plain, headBox: box(0.2, 0.25), bodyBox: box(0.2, 0.58) })).toBeNull();
  expect(headsHigh({ ...plain, headBox: box(0.2, 0.28), bodyBox: box(0.2, 0.75) })).toBeCloseTo(6.875);
  expect(headsHigh({ ...plain, headBox: box(0.2, 0.2) })).toBeNull();
  expect(headsHigh({ ...plain, headBox: box(0.2, 0.5) })).toBeNull();
});

test("the figure gets the size of the matched mannequin, so a child is drawn shorter", async () => {
  expect((await readTraits(PHOTO, { mannequin: "6.7" })).target).toEqual({ rows: 78, headsHigh: 4.33 });
  expect(figureSize("child", "1.7")).toEqual({ rows: 42, headsHigh: 2.33 });
  // A mannequin of another adult build is still an adult's size.
  expect(figureSize("broad", "6.7")).toEqual({ rows: 78, headsHigh: 4.33 });
});

test("a child never gets an adult's size from a match that looked at someone else, nor an adult a child's", async () => {
  expect(figureSize("child", "6.7")).toEqual(figureSize("child"));
  const { target } = await readTraits(PHOTO, { answers: match("2"), mannequin: "1.7" });
  expect(target).toEqual(plain.target);
});

test("with no mannequin the build decides the size", () => {
  expect(figureSize("child")).toEqual({ rows: 52, headsHigh: 3.06 });
  expect(figureSize("average", "not a kept one")).toEqual(plain.target);
  expect(figureSize("broad")).toEqual({ rows: 78, headsHigh: 3.55 });
});

test("structure is stated, silhouette is rough, and a plain person needs no appearance lines", () => {
  expect(promptLines(plain)).toEqual([
    "The person has a slim build.",
    "The person in the photo is about 6 heads tall, from the top of the hair or hat to the soles.",
    "The person stands upright.",
    "The arm on the left side of the picture hangs down beside the body.",
    "The arm on the right side of the picture has its hand on the hip or in a pocket.",
    "The body faces the viewer.",
    "The head is straight and faces the viewer.",
    "Hair, roughly: short, close to the head.",
    "Top, roughly: loose.",
    "Legs, roughly: shorts.",
    "Shoes, roughly: bulky.",
  ]);
});

test("what the photo cuts off is to be invented, and isn't described", () => {
  const lines = promptLines(
    person({ lowest: "waist", stance: "not visible", leftArm: "not visible", bottomShape: "not visible", footwear: "not visible" }),
  );
  expect(lines).toContain("The photo doesn't show what the legs do. Draw the person standing.");
  expect(lines).toContain("The photo doesn't show the arm on the left side of the picture. Draw it to suit the pose.");
  expect(lines).toContain("The photo cuts off the legs. Draw them, and the shoes, to suit the outfit.");
  expect(lines.join()).not.toMatch(/Legs, roughly|Shoes, roughly/);
});

test("appearance is flagged, never described, and comes last", () => {
  const busy = person({ hairColours: "more", topColours: "more", bottomColours: "more", onHead: "yes", onFace: "yes", carried: "yes" });
  expect(promptLines(busy)).toEqual([
    ...promptLines(plain),
    "The hair has more than one colour. Keep the arrangement as in the photo.",
    "The top has more than one colour. Keep the arrangement as in the photo.",
    "The clothes on the legs have more than one colour. Keep the arrangement as in the photo.",
    "There is something on the head. Keep it as in the photo.",
    "There is something on the face. Keep it as in the photo.",
    "The person holds something or wears something across the body. Keep it as in the photo.",
  ]);
  expect(flags(busy)).toEqual({ hair: true, top: true, bottom: true, onHead: true, onFace: true, carried: true });
  expect(Object.values(flags(plain))).not.toContain(true);
});

const NAMED =
  /\b(black|white|gr[ae]y|red|orange|yellow|green|blue|purple|pink|brown|blonde?|beige|gold|silver|dark|light|pattern|stripe[sd]?|check(ed)?|plaid|dots?|logo|lettering)\b/i;
const options = Object.entries(ALL_QUESTIONS).flatMap(([name, question]) =>
  "criteria" in question ? Object.keys(question.criteria).map((option) => [name, option]) : [],
);

test.each(options)("no line names a colour or a pattern, and every answer is worded: %s, %s", (name, option) => {
  const text = promptLines(person({ [name]: option })).join("\n");
  expect(text).not.toMatch(NAMED);
  expect(text).not.toMatch(/undefined/);
});

test.each(options.filter(([name]) => ["people", "subject", "light", "skin"].includes(name)))(
  "%s is for code only: the image model isn't told it is %s",
  (name, option) => expect(promptLines(person({ [name]: option }))).toEqual(promptLines(plain)),
);
