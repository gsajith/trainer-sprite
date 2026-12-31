import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { encode } from "@/lib/png";
import { pieces, sticker } from "@/lib/sticker";
import { drawPicture, readCreature } from "./picture";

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

test("a group's sprite is smoothed on the page only where one of its pixels gets less than one of the screen's", () => {
  const smooth = new Set<boolean>();
  const context = { putImageData: () => {}, resetTransform: () => {}, imageSmoothingEnabled: true, drawImage: (_: unknown, _x: number, _y: number, width?: number) => void (width && smooth.add(context.imageSmoothingEnabled)) };
  vi.stubGlobal("ImageData", class {});
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
  const sprite = { width: 160, height: 192, data: new Uint8ClampedArray(160 * 192 * 4).fill(255) };
  const placed = { whole: sticker(sprite, 1, true), pieces: pieces(sprite, 1, true), place: { x: 0.5, y: 0.5, times: 4 } };
  const smoothed = (width: number) => {
    smooth.clear();
    drawPicture({ getContext: () => context } as never, { size: { width: 1080, height: 1350 }, behind: undefined, stickers: [placed] }, { width, height: width * 1.25 });
    return [...smooth];
  };
  expect(smoothed(238)).toEqual([true]); // a window 320 px wide at 1x
  for (const whole of [270, 540, 810]) expect(smoothed(whole), `${whole}`).toEqual([false]);
});
