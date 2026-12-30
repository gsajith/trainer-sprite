import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { encode } from "@/lib/png";
import { readCreature } from "./picture";

const fetched = vi.fn<typeof fetch>();
beforeEach(() => void vi.stubGlobal("fetch", fetched));
afterEach(() => void vi.unstubAllGlobals());

const png = (side: number, alpha: number) => encode({ width: side, height: side, data: new Uint8ClampedArray(side * side * 4).fill(alpha) });
const read = (body: BodyInit) => (fetched.mockResolvedValue(new Response(body)), readCreature("/1.png"));

test("a creature's picture is read, and one that is too large, clear or no picture counts as not loaded", async () => {
  expect(await read(await png(96, 255))).toMatchObject({ width: 96, height: 96 });
  expect(await read(await png(257, 255))).toBeUndefined();
  for (const alpha of [0, 127]) expect(await read(await png(96, alpha))).toBeUndefined();
  expect(await read(new Uint8Array(200_001))).toBeUndefined();
  expect(await read("not found")).toBeUndefined();
});

test("a file that is far too large isn't read to its end", async () => {
  let sent = 0;
  const large = new ReadableStream({ pull: (to) => ((sent += 10_000) > 3_000_000 ? to.close() : to.enqueue(new Uint8Array(10_000))) });
  expect(await read(large)).toBeUndefined();
  expect(sent).toBeLessThan(300_000);
});

test("the request for a creature's picture says nothing about the visitor, and doesn't wait for ever", async () => {
  await read(await png(8, 255));
  expect(fetched.mock.lastCall![1]).toEqual({ credentials: "omit", referrerPolicy: "no-referrer", signal: expect.any(AbortSignal) });
});
