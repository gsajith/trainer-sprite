import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ADULT, draw } from "./draw";

const photo = Buffer.from("a photo");
const pictures = { sheet: btoa("sheet"), mannequin: btoa("grey") };
const answer = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => Response.json(body, { status }));

beforeEach(() => {
  vi.stubEnv("TYPESAFE_API_KEY", "test key");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "site.example");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("sends the photo and pictures with the key api/draw.py expects", async () => {
  const send = answer(200, { raw: btoa("raw"), cost: 0.0747 });
  vi.stubGlobal("fetch", send);
  expect(await draw(photo, pictures)).toEqual({ raw: Buffer.from("raw"), cost: 0.0747 });
  const [url, options] = send.mock.calls[0];
  expect(url).toBe("https://site.example/api/draw");
  expect(JSON.parse(Buffer.from(options!.body as Uint8Array).toString())).toEqual({
    model: "openai/gpt-image-2.6-sunburst",
    photo: btoa("a photo"),
    ...pictures,
    people: 1,
  });
  // The self-test of scripts/spike/draw.py holds the Python side to the same key.
  expect(options!.headers).toMatchObject({ Authorization: "Bearer 3ee3336445c795bbfaea13d4fa86bdb87b770cf13b30f8f1245f0d9c4d3572f6" });
});

test("says how many people to draw", async () => {
  const send = answer(200, { raw: btoa("raw"), cost: 0.0747 });
  vi.stubGlobal("fetch", send);
  await draw(photo, pictures, 3);
  expect(JSON.parse(Buffer.from(send.mock.calls[0][1]!.body as Uint8Array).toString())).toMatchObject({ people: 3 });
});

test("five or more are asked for as more, and their number comes back", async () => {
  const send = answer(200, { raw: btoa("raw"), cost: 0.0782, people: 21 });
  vi.stubGlobal("fetch", send);
  expect(await draw(photo, pictures, "more")).toEqual({ raw: Buffer.from("raw"), cost: 0.0782, people: 21 });
  expect(JSON.parse(Buffer.from(send.mock.calls[0][1]!.body as Uint8Array).toString())).toMatchObject({ people: "more" });
});

test("a picture that didn't come says why and what it cost", async () => {
  vi.stubGlobal("fetch", answer(502, { error: "refused", cost: 0.0006 }));
  expect(await draw(photo, pictures)).toEqual({ problem: "refused", cost: 0.0006 });
  vi.stubGlobal("fetch", answer(502, { error: "failed", cost: 0.07 }));
  expect(await draw(photo, pictures)).toEqual({ problem: "failed", cost: 0.07 });
  vi.stubGlobal("fetch", answer(503, { error: "no provider key" }));
  expect(await draw(photo, pictures)).toEqual({ problem: "failed", cost: 0 });
});

test("without an answer the cost is the most it can be", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 504 })));
  expect(await draw(photo, pictures)).toEqual({ problem: "failed", cost: 0.105 });
  expect(await draw(photo, pictures, 4)).toEqual({ problem: "failed", cost: 0.105 });
  expect(await draw(photo, pictures, "more")).toEqual({ problem: "failed", cost: 0.125 });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
  expect(await draw(photo, pictures)).toEqual({ problem: "failed", cost: 0.105 });
  expect(await draw(photo, pictures, "more")).toEqual({ problem: "failed", cost: 0.125 });
});

test("a drawing that broke after a paid call names no cost, and counts as the most it can be", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", answer(500, { error: "the drawing failed" }));
  expect(await draw(photo, pictures)).toEqual({ problem: "failed", cost: 0.105 });
});

test("the grey figure for several people has the name that the load script gives it", () => {
  expect(readFileSync("scripts/load-drawing-pictures.py", "utf8")).toContain(`[("sheet", sheet), ("${ADULT}", adult),`);
});
