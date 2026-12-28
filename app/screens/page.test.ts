import { existsSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { type Pair, pairFile, rowPairs } from "@/lib/pairs";
import { spriteSize } from "@/lib/sprite-size";
import ScreensPage from "./page";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "localhost:3000" }) }));
vi.mock("next/font/google", () => {
  const font = () => ({ className: "", style: { fontFamily: "" } });
  return { DotGothic16: font, Jersey_20: font, Pixelify_Sans: font, Silkscreen: font };
});
afterEach(() => vi.unstubAllEnvs());

test("without PAIRS_FOLDER a dev server shows the public examples, and the home page's row stays empty", async () => {
  vi.stubEnv("PAIRS_FOLDER", "");
  const { props } = await ScreensPage();
  for (const { photo, sprite } of [...props.pairs, props.you]) {
    expect(existsSync(`public${photo}`)).toBe(true);
    expect(spriteSize(sprite)).toEqual({ width: 80, height: 80 });
  }
  expect(await rowPairs(new Headers({ host: "localhost:3000" }))).toEqual([]);
  expect(pairFile(["you", "photo.jpg"])).toBeNull();
});

test("every group has its own sprite and a photo of the same people", async () => {
  vi.stubEnv("PAIRS_FOLDER", "");
  const groups: Pair[] = Object.values((await ScreensPage()).props.groups);
  expect(groups).toHaveLength(3);
  for (const kind of ["photo", "sprite"] as const) expect(new Set(groups.map((one) => one[kind])).size).toBe(3);
});

test.each(["", "/a/folder"])("production has no /screens, with PAIRS_FOLDER %j", async (folder) => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("PAIRS_FOLDER", folder);
  await expect(ScreensPage()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
});
