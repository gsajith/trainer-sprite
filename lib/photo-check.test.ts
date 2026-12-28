import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { checkPhoto } from "./photo-check";
import { CHECK_QUESTIONS } from "./check-questions";

const photo = Buffer.from("the pixels of the photo");
const send = vi.fn<typeof fetch>();
const asked = () => send.mock.calls.map(([url]) => new URL(String(url)).host);

/** What the safety service finds. Everything it can look for in a picture is here, and no picture is needed for it. */
const SAFE = { sexual: false, "self-harm": false, "self-harm/intent": false, "self-harm/instructions": false, violence: false, "violence/graphic": false, "sexual/minors": false, hate: false };
let found: object;
/** What Jev sees. A good photo, until a test changes something. */
const GOOD = { hate: "no", minor: "no", kind: "photo", people: "1", stance: "standing", facing: "front", lowest: "feet", headTop: "inside", face: "clear", covered: "no", light: "normal", sharpness: "sharp", angle: "usual" };
let seen: Partial<Record<keyof typeof GOOD, string | Record<string, number>>>;
const WHERE = { top: 0.05, bottom: 0.95, left: 0.3, right: 0.7 };
let box: typeof WHERE;
let services: Record<string, () => Response | Promise<Response>>;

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
  expect(await checkPhoto(photo)).toEqual({ people: "1", flaws: [] });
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
  expect(await checkPhoto(photo)).toEqual({ people: "1", flaws: [] });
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
  expect(await checkPhoto(photo)).toEqual({ people: "1", flaws });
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
  expect(await checkPhoto(photo)).toEqual(verdict);
});

test("a person who fills less than 45% of the photo's height is small", async () => {
  box = { top: 0.4, bottom: 0.84, left: 0.4, right: 0.5 };
  expect(await checkPhoto(photo)).toEqual({ people: "1", flaws: ["small"] });
  box.bottom = 0.86;
  expect(await checkPhoto(photo)).toEqual({ people: "1", flaws: [] });
});

test.each(["2", "3", "4", "more"])("with %s people it says so, and where the one to draw is", async (people) => {
  seen = { people };
  expect(await checkPhoto(photo)).toEqual({ people, flaws: ["several-people"], person: box });
});

test.each<[Record<string, number>, object]>([
  [{ "1": 0.4, "3": 0.25, "4": 0.2, more: 0.15 }, { people: "3", flaws: ["several-people"], person: WHERE }],
  [{ "0": 0.4, "3": 0.1, "4": 0.2, more: 0.3 }, { people: "more", flaws: ["several-people"], person: WHERE }],
  [{ "1": 0.55, "3": 0.2, "4": 0.25 }, { people: "1", flaws: [] }],
  [{ "2": 0.5, "3": 0.3, "4": 0.15 }, { people: "2", flaws: ["several-people"], person: WHERE }],
  [{ "0": 0.5, "1": 0.3, "3": 0.2 }, { refused: "no-person" }],
])("in doubt about %o, three and up count together", async (people, verdict) => {
  seen = { people };
  expect(await checkPhoto(photo)).toEqual(verdict);
});

const KEYS = /the-safety-key|the-secret-key|cGl4ZWxz/;
test.each<[string, string, () => Response | Promise<Response>]>([
  ["the safety service is down", "ai-gateway.vercel.sh", () => new Response("the-safety-key", { status: 500 })],
  ["the safety service has had enough", "ai-gateway.vercel.sh", () => new Response("the-safety-key", { status: 429 })],
  ["the safety service can't be reached", "ai-gateway.vercel.sh", () => Promise.reject(new TypeError("the-safety-key"))],
  ["the safety service takes too long", "ai-gateway.vercel.sh", () => Promise.reject(new DOMException("the-safety-key", "TimeoutError"))],
  ["the safety service answers without a result", "ai-gateway.vercel.sh", () => Response.json({ results: [] })],
  ["the safety service leaves out a category", "ai-gateway.vercel.sh", () => Response.json({ results: [{ flagged: false, categories: { ...SAFE, sexual: undefined } }] })],
  ["the safety service's answer isn't JSON", "ai-gateway.vercel.sh", () => new Response("the-safety-key")],
  ["Jev is down", "api.typesafe.ai", () => new Response("the-secret-key", { status: 503 })],
  ["Jev leaves out an answer", "api.typesafe.ai", () => Response.json({ answers: { people: { probabilities: { "1": 1 } } } })],
])("when %s the photo doesn't pass, and the error gives nothing away", async (_, host, answer) => {
  services[host] = answer;
  const error = await checkPhoto(photo).then(() => undefined, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(Error);
  expect(`${(error as Error).stack} ${String((error as Error).cause)}`).not.toMatch(KEYS);
  if (host === "ai-gateway.vercel.sh") expect(asked()).toEqual(["ai-gateway.vercel.sh"]);
});
