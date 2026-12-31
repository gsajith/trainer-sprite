import { createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { markup } from "@/lib/test-markup";
import * as privacy from "./privacy/page";
import * as terms from "./terms/page";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/privacy" }));
vi.mock("./who", () => ({ whoIsHere: async () => undefined }));

// What the terms and the privacy page say while one sprite may show several people and children (lib/groups.ts), and while it may not.
const page = ({ default: Page }: { default: () => React.ReactNode }, setting: string) => {
  vi.stubEnv("GROUP_SPRITES", setting);
  return markup(createElement(Page));
};
afterEach(() => vi.unstubAllEnvs());

const ADULTS_ONLY = "<li>Only upload a photo that you have the right to use.</li><li>Only upload a photo of yourself, or of an adult who has agreed to it.</li>";
const EVERYONE =
  "<li>By uploading a photo, you confirm that you have the right to use it.</li><li>Everyone in the photo has agreed to it. For a child, a parent or guardian has agreed.</li>";
const FOR_ADULTS = "SpriteBooth is for adults. ";
const CHILDREN = "A photo you upload can show children. We handle it the same way as any other photo. ";
const UNDER_18 = "If someone under 18 has used SpriteBooth, tell us and we&#x27;ll delete their data.";

test("without group sprites the terms ask for a photo of one adult", async () => {
  const off = await page(terms, "");
  expect(off).toContain(ADULTS_ONLY);
  expect(off).toContain("December 27, 2026");
});

test("with group sprites only the rules for a photo and the date of the terms differ", async () => {
  const off = await page(terms, "");
  expect(await page(terms, "1")).toBe(off.replace(ADULTS_ONLY, EVERYONE).replace("December 27, 2026", "December 29, 2026"));
});

test("with group sprites the privacy page only gains the words about children", async () => {
  const off = await page(privacy, "");
  expect(off).toContain(FOR_ADULTS + UNDER_18);
  expect(await page(privacy, "1")).toBe(off.replace(FOR_ADULTS, FOR_ADULTS + CHILDREN));
});

test("neither page is built ahead with the build's setting", () => {
  expect([terms.dynamic, privacy.dynamic]).toEqual(["force-dynamic", "force-dynamic"]);
});
