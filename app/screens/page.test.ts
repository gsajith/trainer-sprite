import { existsSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { fakePhoto, fakeSprite } from "@/lib/fake-sprite";
import { type Pair, pairFile, rowPairs } from "@/lib/pairs";
import { spriteSize } from "@/lib/sprite-size";
import ScreensPage from "./page";
import { SpinScreen } from "./spin/spin-screen";
import { Tuner } from "./tuner";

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

test.each(["wide", "square", "tall", "large-wide", "large-square", "large-tall", "large-upright"] as const)("the %s group has its own sprite and the photo of the same people", async (shape) => {
  vi.stubEnv("PAIRS_FOLDER", "");
  const { photo, sprite }: Pair = (await ScreensPage()).props.groups[shape];
  expect(photo).toBe(`data:image/jpeg;base64,${(await fakePhoto(shape)).toString("base64")}`);
  expect(sprite).toBe(`data:image/png;base64,${(await fakeSprite(shape)).sprite.toString("base64")}`);
});

test.each(["", "/a/folder"])("production has no /screens, with PAIRS_FOLDER %j", async (folder) => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("PAIRS_FOLDER", folder);
  await expect(ScreensPage()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
});

test("only state=spin opens the spin, and production has none", async () => {
  vi.stubEnv("PAIRS_FOLDER", "");
  vi.stubEnv("SPIN_FOLDER", "");
  const open = async (query: Record<string, string>) => (await ScreensPage({ searchParams: Promise.resolve(query) })).type;
  expect(await open({ state: "spin" })).toBe(SpinScreen);
  expect(await open({ state: "chosen" })).toBe(Tuner);
  expect(await open({})).toBe(Tuner);
  vi.stubEnv("NODE_ENV", "production");
  await expect(open({ state: "spin" })).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
});
