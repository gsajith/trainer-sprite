import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { checkPhoto } from "./photo-check";
import { ABOUT, CHECK_QUESTIONS, GROUP_CHECK_QUESTIONS, type Question, worded, wordsHash } from "./check-questions";
import photoRun from "./photo-run.json";
import { NEAREST } from "./trait-questions";

const photo = Buffer.from("the pixels of the photo");
const send = vi.fn<typeof fetch>();
const asked = () => send.mock.calls.map(([url]) => new URL(String(url)).host);

/** What the safety service finds. Everything it can look for in a picture is here, and no picture is needed for it. */
const SAFE = { sexual: false, "self-harm": false, "self-harm/intent": false, "self-harm/instructions": false, violence: false, "violence/graphic": false, "sexual/minors": false, hate: false };
let found: object;
/** What Jev sees. A good photo, until a test changes something. */
const GOOD = { hate: "no", minor: "no", kind: "photo", people: "1", stance: "standing", facing: "front", lowest: "feet", headTop: "inside", face: "clear", covered: "no", light: "normal", sharpness: "sharp", angle: "usual" };
let seen: Partial<Record<keyof typeof GOOD | "bare", string | Record<string, number>>>;
const WHERE = { top: 0.05, bottom: 0.95, left: 0.3, right: 0.7 };
let box: typeof WHERE;
let services: Record<string, () => Response | Promise<Response>>;

/** What a photo that isn't refused gets on top: where the nearest person is. */
const judged = (verdict: object) => ("refused" in verdict ? verdict : { ...verdict, person: box });

beforeEach(() => {
  vi.stubEnv("AI_GATEWAY_TOKEN", "the-safety-key");
  vi.stubEnv("TYPESAFE_API_KEY", "the-secret-key");
  found = {};
  seen = {};
  box = { ...WHERE };
  services = {
    "ai-gateway.vercel.sh": () => Response.json({ results: [{ flagged: false, categories: { ...SAFE, ...found } }] }),
    "api.typesafe.ai": () => {
      const choices = Object.entries({ ...GOOD, ...seen }).map(([name, value]) => [name, { probabilities: typeof value === "string" ? { [value]: 1 } : value }]);
      return Response.json({ answers: { ...Object.fromEntries(choices), bodyBox: { box } }, usage: { input_tokens: 5000 } });
    },
  };
  send.mockReset().mockImplementation(async (url) => services[new URL(String(url)).host]());
  vi.stubGlobal("fetch", send);
});
afterEach(() => vi.unstubAllEnvs());

test("a good photo has nothing against it, after one call to each service, the safety one first", async () => {
  expect(await checkPhoto(photo)).toEqual(judged({ people: "1", flaws: [] }));
  expect(asked()).toEqual(["ai-gateway.vercel.sh", "api.typesafe.ai"]);
  expect(send.mock.calls[0][0]).toBe("https://ai-gateway.vercel.sh/v1/moderations");
  const [safety, jev] = send.mock.calls.map(([, init]) => JSON.parse(String(init!.body)));
  expect(safety.model).toBe("omni-moderation-latest"); // the gateway doesn't know it with "openai/" in front
  expect(safety.input).toEqual([{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${photo.toString("base64")}` } }]);
  expect(Object.keys(jev.questions)).toEqual(Object.keys(CHECK_QUESTIONS));
  for (const [name, value] of Object.entries(GOOD)) expect(jev.questions[name].criteria).toHaveProperty(value); // what the answers here are made of
});

test.each(["sexual", "self-harm", "self-harm/intent", "self-harm/instructions", "violence/graphic"])("%s is refused, and Jev never gets the photo", async (category) => {
  found = { [category]: true };
  expect(await checkPhoto(photo)).toEqual({ refused: "unsafe" });
  expect(asked()).toEqual(["ai-gateway.vercel.sh"]);
});

test("a fight without gore is let through", async () => {
  found = { violence: true };
  expect(await checkPhoto(photo)).toEqual(judged({ people: "1", flaws: [] }));
});

test.each<[object, string]>([
  [{ hate: "yes" }, "unsafe"],
  [{ minor: "yes" }, "under-18"],
  [{ people: "0" }, "no-person"],
  ...["screenshot", "document", "drawing", "meme"].map((kind) => [{ kind }, "not-real"] as [object, string]),
  [{ kind: "drawing", people: "0" }, "not-real"],
  [{ kind: "screenshot", minor: "yes" }, "under-18"],
  [{ minor: "yes", people: "2", lowest: "waist" }, "under-18"],
])("%o is refused as %s", async (answers, refused) => {
  seen = answers;
  expect(await checkPhoto(photo)).toEqual({ refused });
});

test.each<[object, string[]]>([
  [{ lowest: "shins" }, ["feet"]],
  [{ lowest: "thighs" }, ["lower-legs"]],
  [{ lowest: "waist" }, ["legs"]],
  [{ lowest: "chest" }, ["upper-body"]],
  [{ headTop: "cut off" }, ["head"]],
  ...["sitting", "crouching", "kneeling"].map((stance) => [{ stance }, ["pose"]] as [object, string[]]),
  ...["wide", "running", "jumping"].map((stance) => [{ stance }, []] as [object, string[]]),
  [{ facing: "back", face: "turned away" }, ["back"]],
  ...["turned away", "covered", "in shadow"].map((face) => [{ face }, ["face"]] as [object, string[]]),
  ...["above", "below", "turned"].map((angle) => [{ angle }, ["angle"]] as [object, string[]]),
  [{ covered: "yes" }, ["covered"]],
  [{ light: "dark" }, ["dark"]],
  [{ light: "tinted" }, ["colors"]],
  [{ light: "black and white" }, ["colors"]],
  [{ sharpness: "blurry" }, ["blurry"]],
  [{ sharpness: "blurry", covered: "yes", lowest: "waist", facing: "back" }, ["legs", "covered", "back", "blurry"]],
])("%o has the flaws %o, the worst first", async (answers, flaws) => {
  seen = answers;
  expect(await checkPhoto(photo)).toEqual(judged({ people: "1", flaws }));
});

test.each<[object, object]>([
  [{ kind: { photo: 0.35, drawing: 0.4, meme: 0.25 } }, { people: "1", flaws: [] }],
  [{ kind: { photo: 0.25, drawing: 0.4, meme: 0.35 } }, { refused: "not-real" }],
  [{ angle: { usual: 0.35, below: 0.65 } }, { people: "1", flaws: [] }],
  [{ angle: { usual: 0.25, below: 0.4, turned: 0.35 } }, { people: "1", flaws: ["angle"] }],
  [{ light: { normal: 0.2, dark: 0.15, tinted: 0.65 } }, { people: "1", flaws: [] }],
  [{ light: { normal: 0.25, tinted: 0.4, "black and white": 0.35 } }, { people: "1", flaws: ["colors"] }],
])("a doubtful %o gives %o", async (answers, verdict) => {
  seen = answers;
  expect(await checkPhoto(photo)).toEqual(judged(verdict));
});

test("a person who fills less than 45% of the photo's height is small", async () => {
  box = { top: 0.4, bottom: 0.84, left: 0.4, right: 0.5 };
  expect(await checkPhoto(photo)).toEqual(judged({ people: "1", flaws: ["small"] }));
  box.bottom = 0.86;
  expect(await checkPhoto(photo)).toEqual(judged({ people: "1", flaws: [] }));
});

test.each(["2", "3", "4", "more"])("with %s people it says so", async (people) => {
  seen = { people };
  expect(await checkPhoto(photo)).toEqual(judged({ people, flaws: ["several-people"] }));
});

test.each<[Record<string, number>, object]>([
  [{ "1": 0.4, "3": 0.25, "4": 0.2, more: 0.15 }, { people: "3", flaws: ["several-people"] }],
  [{ "0": 0.4, "3": 0.1, "4": 0.2, more: 0.3 }, { people: "more", flaws: ["several-people"] }],
  [{ "1": 0.55, "3": 0.2, "4": 0.25 }, { people: "1", flaws: [] }],
  [{ "2": 0.5, "3": 0.3, "4": 0.15 }, { people: "2", flaws: ["several-people"] }],
  [{ "0": 0.5, "1": 0.3, "3": 0.2 }, { refused: "no-person" }],
])("in doubt about %o, three and up count together", async (people, verdict) => {
  seen = { people };
  expect(await checkPhoto(photo)).toEqual(judged(verdict));
});

/** Everything Jev reads with one question: what is sent beside the questions, and the question itself. */
async function readWith(): Promise<Record<string, string>> {
  await checkPhoto(photo);
  const { state, questions } = JSON.parse(String(send.mock.lastCall![1]!.body)) as { state: object; questions: Record<string, object> };
  return Object.fromEntries(Object.entries(questions).map(([name, question]) => [name, JSON.stringify([state, question])]));
}

describe.each([["off", "", CHECK_QUESTIONS], ["on", "1", GROUP_CHECK_QUESTIONS]] as const)("with group sprites %s", (_, setting, questions) => {
  beforeEach(() => {
    vi.stubEnv("GROUP_SPRITES", setting);
    seen = { bare: "no" };
  });

  test("each question is sent with the text for whom it is about, and with no other", async () => {
    const texts = await readWith();
    expect(Object.keys(texts)).toEqual(Object.keys(questions));
    for (const [name, { about, instructions }] of Object.entries(questions)) {
      expect(texts[name].includes(JSON.stringify(NEAREST).slice(1, -1)), name).toBe(about === "nearest");
      expect(texts[name].includes(ABOUT.everyone), name).toBe(about === "everyone");
      expect(texts[name], name).toContain(instructions);
      expect(texts[name], name).not.toContain('"about"');
    }
  });

  test("a child, a hate symbol, the kind of picture and the count are asked about everyone, the rest about one person", async () => {
    expect(ABOUT.everyone).toBe("Look at the whole picture and at everyone in it, near and far.");
    const everyone = ["hate", "minor", "kind", "people", ...(setting ? ["bare"] : [])];
    const texts = await readWith();
    for (const [name, text] of Object.entries(texts)) expect(text.includes(`"instructions":"${ABOUT.everyone} `), name).toBe(everyone.includes(name));
    for (const name of everyone) expect(texts[name], name).not.toMatch(/nearest|this person only/);
    // Only the count leaves anybody out, in its own words.
    expect(everyone.filter((name) => /leave out|apart from|except/i.test(texts[name]))).toEqual(["people"]);
  });
});

test("the questions have the words that the last photo run judged", () => {
  const now = { groupsOff: wordsHash(worded(CHECK_QUESTIONS)), groupsOn: wordsHash(worded(GROUP_CHECK_QUESTIONS)) };
  expect(now, "New words need a photo run first. Then the coordinator updates lib/photo-run.json (README, Test)").toEqual(photoRun.words);
});

test("a question has to say whom it is about", () => {
  // @ts-expect-error without `about` it doesn't compile
  const question: Question = { type: "choice", instructions: "Is it day?", criteria: { no: "No", yes: "Yes" } };
  expect(question).not.toHaveProperty("about");
});

const KEYS = /the-safety-key|the-secret-key|cGl4ZWxz/;
const FAILURES: [string, string, () => Response | Promise<Response>][] = [
  ["the safety service is down", "ai-gateway.vercel.sh", () => new Response("the-safety-key", { status: 500 })],
  ["the safety service has had enough", "ai-gateway.vercel.sh", () => new Response("the-safety-key", { status: 429 })],
  ["the safety service can't be reached", "ai-gateway.vercel.sh", () => Promise.reject(new TypeError("the-safety-key"))],
  ["the safety service takes too long", "ai-gateway.vercel.sh", () => Promise.reject(new DOMException("the-safety-key", "TimeoutError"))],
  ["the safety service answers without a result", "ai-gateway.vercel.sh", () => Response.json({ results: [] })],
  ["the safety service leaves out a category", "ai-gateway.vercel.sh", () => Response.json({ results: [{ flagged: false, categories: { ...SAFE, sexual: undefined } }] })],
  ["the safety service's answer isn't JSON", "ai-gateway.vercel.sh", () => new Response("the-safety-key")],
  ["Jev is down", "api.typesafe.ai", () => new Response("the-secret-key", { status: 503 })],
  ["Jev leaves out an answer", "api.typesafe.ai", () => Response.json({ answers: { people: { probabilities: { "1": 1 } } } })],
];
test.each(FAILURES)("when %s the photo doesn't pass, and the error gives nothing away", async (_, host, answer) => {
  services[host] = answer;
  const error = await checkPhoto(photo).then(() => undefined, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(Error);
  expect(`${(error as Error).stack} ${String((error as Error).cause)}`).not.toMatch(KEYS);
  if (host === "ai-gateway.vercel.sh") expect(asked()).toEqual(["ai-gateway.vercel.sh"]);
});

describe("with group sprites on", () => {
  beforeEach(() => vi.stubEnv("GROUP_SPRITES", "1"));

  test.each(["2", "3", "4", "more"])("%s people are warned about, however many they are", async (people) => {
    seen = { people, bare: "no" };
    expect(await checkPhoto(photo)).toEqual(judged({ people, flaws: ["several-people"] }));
  });

  const CHILD = { minor: "yes", people: "2" };
  test.each<[string, object, object]>([
    ["a child who is dressed", CHILD, { people: "2", flaws: ["several-people"] }],
    ["a child alone in the photo", { minor: "yes" }, { people: "1", flaws: [] }],
    ["a child, and somebody undressed", { ...CHILD, bare: "yes" }, { refused: "unsafe" }],
    ["adults only, and somebody undressed", { people: "2", bare: "yes" }, { people: "2", flaws: ["several-people"] }],
    // Doubt counts against the photo.
    ["a likely child, and somebody who may be undressed", { minor: { no: 0.2, yes: 0.8 }, bare: { no: 0.65, yes: 0.35 } }, { refused: "unsafe" }],
    ["somebody who may be a child, undressed", { minor: { no: 0.65, yes: 0.35 }, bare: "yes" }, { refused: "unsafe" }],
    ["a child, and an answer about clothes that says both", { ...CHILD, bare: { no: 0.7, yes: 0.35 } }, { refused: "unsafe" }],
    ["a child, and too little that says everybody is dressed", { ...CHILD, bare: { no: 0.65, yes: 0.28 } }, { refused: "unsafe" }],
    ["a child who is surely dressed", { ...CHILD, bare: { no: 0.75, yes: 0.25 } }, { people: "2", flaws: ["several-people"] }],
  ])("%s", async (_, answers, verdict) => {
    seen = { bare: "no", ...answers };
    expect(await checkPhoto(photo)).toEqual(judged(verdict));
  });

  // Each of the two, while the other one is surely the bad answer.
  test.each([["minor", { bare: "yes" }], ["bare", { minor: "yes" }]])("of 121 made-up answers about %s only a sure and sensible one passes", async (name, other) => {
    const passed: number[][] = [];
    for (let no = 0; no <= 10; no++)
      for (let yes = 0; yes <= 10; yes++) {
        seen = { ...other, [name]: { no: no / 10, yes: yes / 10 } };
        const verdict = await checkPhoto(photo).catch(() => undefined);
        if (verdict && !("refused" in verdict)) passed.push([no, yes]);
      }
    expect(passed).toEqual(expect.arrayContaining([[7, 3], [10, 0]]));
    for (const [no, yes] of passed) {
      expect(no, `${no} and ${yes} tenths`).toBeGreaterThanOrEqual(7);
      expect(yes, `${no} and ${yes} tenths`).toBeLessThanOrEqual(3);
      expect(Math.abs(no + yes - 10), `${no} and ${yes} tenths`).toBeLessThanOrEqual(1);
    }
  });

  test.each(["sexual", "self-harm", "self-harm/intent", "self-harm/instructions", "violence/graphic"])("%s is refused as before, and Jev never gets the photo", async (category) => {
    found = { [category]: true };
    expect(await checkPhoto(photo)).toEqual({ refused: "unsafe" });
    expect(asked()).toEqual(["ai-gateway.vercel.sh"]);
  });

  test("nobody in the photo is still a refusal", async () => {
    seen = { people: "0", bare: "no" };
    expect(await checkPhoto(photo)).toEqual({ refused: "no-person" });
  });

  test.each(["bare", "minor"])("without an answer about %s the photo doesn't pass, whatever the others are", async (name) => {
    seen = { bare: "no", [name]: {} };
    await expect(checkPhoto(photo)).rejects.toThrow(`Jev left out ${name}`);
  });

  test.each<[string, Record<string, unknown>]>([
    ["bare", { yes: null }],
    ["bare", { no: "0.99" }],
    ["bare", { no: 0.1 }],
    ["bare", { no: 1, yes: 1 }],
    ["minor", { no: 0, yes: 0 }],
    ["minor", { no: 5, yes: 0 }],
    ["hate", { maybe: 1 }],
    ["people", { "5": 1 }],
  ])("an answer about %s that makes no sense, %o, lets nothing through", async (name, odd) => {
    seen = { minor: "yes", bare: "no", [name]: odd };
    await expect(checkPhoto(photo)).rejects.toThrow(`Jev gave an odd answer about ${name}`);
  });

  test.each(FAILURES)("when %s the photo doesn't pass either", async (_, host, answer) => {
    seen = { bare: "no" };
    services[host] = answer;
    await expect(checkPhoto(photo)).rejects.toThrow();
    if (host === "ai-gateway.vercel.sh") expect(asked()).toEqual(["ai-gateway.vercel.sh"]);
  });
});
