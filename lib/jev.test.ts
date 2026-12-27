import { inspect } from "node:util";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { askJev, callJev, JevError } from "./jev";

const KEY = "made-up-key";
const PHOTO = "cGhvdG8=";
const ask = () => callJev({ "picture-photo": { format: "jpeg", base64: PHOTO } }, { photo: "picture-photo" }, {});

const jev = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", jev);
  vi.stubEnv("TYPESAFE_API_KEY", KEY);
  jev.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const quoted = `Bearer ${KEY} ${PHOTO}`;
/** What the real fetch does with headers it can't send: throws, quoting the value. */
const checksHeaders: typeof fetch = async (_, init) => {
  new Headers(init?.headers);
  return Response.json({ answers: {} });
};

test.each<[string, string, typeof fetch, string, string]>([
  ["a line break in the key", `${KEY}\nmore`, checksHeaders, "TypeError", "The call to Jev failed"],
  ["a character no header can hold", `${KEY}\u2026`, checksHeaders, "TypeError", "The call to Jev failed"],
  [
    "a network error",
    KEY,
    async () => { throw new TypeError(`fetch failed: ${quoted}`, { cause: new Error(quoted) }); },
    "TypeError",
    "The call to Jev failed",
  ],
  ["a timeout", KEY, async () => { throw new DOMException(quoted, "TimeoutError"); }, "TimeoutError", "The call to Jev failed"],
  ["a refusal", KEY, async () => new Response(quoted, { status: 401 }), "Error", "Jev answered 401"],
  ["a reply that isn't JSON", KEY, async () => new Response(quoted), "SyntaxError", "The call to Jev failed"],
])("%s is reported without the key, the headers or the reply", async (_, key, reply, name, message) => {
  vi.stubEnv("TYPESAFE_API_KEY", key);
  jev.mockImplementation(reply);
  const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level));

  const error = await ask().catch((thrown: unknown) => thrown);
  expect(error).toMatchObject({ name, message });
  // As a log would print it, with its stack, cause and every property.
  const printed = inspect(error, { depth: Infinity, showHidden: true });
  for (const secret of [KEY, PHOTO, "Bearer"]) expect(printed).not.toContain(secret);
  for (const log of logs) expect(log).not.toHaveBeenCalled();
});

test("a refusal carries its status", async () => {
  jev.mockResolvedValue(new Response("", { status: 413 }));
  const error = await ask().catch((thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(JevError);
  expect(error).toMatchObject({ status: 413 });
});

test("a successful call sends the key and returns the answers", async () => {
  const answers = { people: { probabilities: { "1": 1 } } };
  jev.mockImplementation(async () => Response.json({ answers, usage: { input_tokens: 5 } }));
  expect(await ask()).toEqual(answers);
  expect(new Headers(jev.mock.calls[0][1]?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
  expect(await askJev({}, {}, {})).toEqual({ people: { "1": 1 } });
});
