import { createHash } from "node:crypto";
import { createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { markup } from "@/lib/test-markup";
import { UPDATED } from "./policy-dates";
import PrivacyPage from "./privacy/page";
import TermsPage from "./terms/page";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/privacy" }));
vi.mock("./who", () => ({ whoIsHere: async () => undefined }));
afterEach(() => vi.unstubAllEnvs());

// Whether the date is the right day, no test can tell.
test.each([
  ["terms", "off", TermsPage],
  ["terms", "on", TermsPage],
  ["privacy", "off", PrivacyPage],
  ["privacy", "on", PrivacyPage],
] as const)("the words of the %s page, with group sprites %s, are the ones its date stands for", async (name, groups, Page) => {
  vi.stubEnv("GROUP_SPRITES", groups === "on" ? "1" : "");
  const [, date, body] = (await markup(createElement(Page))).match(/<p>Last updated (.*?)<\/p>(.*)<\/div>/s)!;
  const text = body.replace(/<\/(p|li|h2)>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const words = createHash("sha256").update(text).digest("hex").slice(0, 12);
  expect({ date, words }, `the words of the ${name} page changed: put the new date and the new hash into app/policy-dates.ts`).toEqual(UPDATED[name][groups]);
});
