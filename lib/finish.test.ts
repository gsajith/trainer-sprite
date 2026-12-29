import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { finish, FinishBusy } from "./finish";

const raw = Buffer.from("a raw picture");
const answer = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => Response.json(body, { status }));

beforeEach(() => {
  vi.stubEnv("TYPESAFE_API_KEY", "test key");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "site.example");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("sends the picture with the key api/finish.py expects, and gives both PNGs back", async () => {
  const send = answer(200, { sprite: btoa("small"), scaled: btoa("big"), figure: [76, 60], problem: "height" });
  vi.stubGlobal("fetch", send);
  expect(await finish(raw)).toEqual({ sprite: Buffer.from("small"), scaled: Buffer.from("big"), figure: [76, 60], problem: "height" });
  const [url, options] = send.mock.calls[0];
  expect(url).toBe("https://site.example/api/finish");
  expect(Buffer.from(options!.body as Uint8Array)).toEqual(raw);
  // The self-test of scripts/spike/finish.py holds the Python side to the same key.
  expect(options!.headers).toMatchObject({ Authorization: "Bearer 6a4dab5902c10166f1d437ad1047a56eeec62d6dc254e137f03a1789beba33e7" });
});

test("says how many people the picture shows, and asks for one person as it always did", async () => {
  const send = vi.fn<typeof fetch>(async () => Response.json({ sprite: "", scaled: "", figure: [100, 90], problem: null }));
  vi.stubGlobal("fetch", send);
  await finish(raw, 3);
  await finish(raw, 21);
  await finish(raw, 1);
  expect(send.mock.calls.map(([, init]) => new Headers(init!.headers).get("X-People"))).toEqual(["3", "21", null]);
  expect(new Set(send.mock.calls.map(([url]) => url))).toEqual(new Set(["https://site.example/api/finish"])); // a host can log an address
});

test("a refusal is an error that says why", async () => {
  vi.stubGlobal("fetch", answer(422, { error: "no figure in the picture" }));
  await expect(finish(raw)).rejects.toThrow("finish: 422 no figure in the picture");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 504 })));
  await expect(finish(raw)).rejects.toThrow("finish: 504 no answer");
});

test("a busy function is an error that says to try again, and no other refusal is", async () => {
  vi.stubGlobal("fetch", answer(503, { error: "busy" }));
  await expect(finish(raw)).rejects.toThrow(FinishBusy);
  await expect(finish(raw)).rejects.toThrow("busy, try again");
  vi.stubGlobal("fetch", answer(422, { error: "no figure in the picture" }));
  await expect(finish(raw)).rejects.not.toThrow(FinishBusy);
});

test("a picture over Vercel's limit isn't sent", async () => {
  const send = answer(200, {});
  vi.stubGlobal("fetch", send);
  await expect(finish(Buffer.alloc(4_500_001))).rejects.toThrow("too large");
  expect(send).not.toHaveBeenCalled();
});
