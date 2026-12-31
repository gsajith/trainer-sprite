import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCESS_COOKIE, accessToken } from "@/lib/access";
import MatchPage from "./page";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }) }));

const page = async () => renderToStaticMarkup(await MatchPage());

beforeEach(() => {
  for (const name of ["TYPESAFE_API_KEY", "DATABASE_URL", "MATCH_ACCESS_CODE"]) vi.stubEnv(name, "set");
  jar.clear();
});
afterEach(() => vi.unstubAllEnvs());

test("the Match tab opens only with the cookie that the code gives", async () => {
  const closed = await page();
  expect(closed).toContain("Access code");
  expect(closed).not.toContain('type="file"');
  jar.set(ACCESS_COOKIE, "set"); // the code itself is no cookie
  expect(await page()).toBe(closed);
  jar.set(ACCESS_COOKIE, accessToken());
  expect(await page()).not.toContain("Access code");
  expect(await page()).toContain('type="file"');
});

test("without a code set nobody gets in, not even with an old cookie", async () => {
  jar.set(ACCESS_COOKIE, accessToken());
  vi.stubEnv("MATCH_ACCESS_CODE", undefined);
  expect(await page()).toContain("Access code");
});
