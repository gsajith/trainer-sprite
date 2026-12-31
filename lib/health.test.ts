import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MOST_A_MINUTE, tell } from "./health";

let outside = false;
const behind: (() => Promise<void>)[] = [];
vi.mock("next/server", () => ({
  after: (work: () => Promise<void>) => {
    if (outside) throw new Error("`after` was called outside a request scope");
    behind.push(work);
  },
}));
const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
  behind.length = 0;
});
afterEach(() => {
  outside = false;
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

test("a flood of one event stops at a minute's limit, and neither another event nor a drawing that ran stops with it", () => {
  const flood = () => {
    for (let i = 0; i < 2 * MOST_A_MINUTE; i++) tell({ event: "turned away", limit: "photo limit" });
    return behind.splice(0).length;
  };
  expect(flood()).toBe(MOST_A_MINUTE);
  tell({ event: "turned away", limit: "daily cap" });
  expect(behind.splice(0)).toHaveLength(1);
  for (let i = 0; i < 2 * MOST_A_MINUTE; i++) tell({ event: "drawing made", paid: true, seconds: 40, cost: 0.07 });
  expect(behind.splice(0)).toHaveLength(2 * MOST_A_MINUTE);
  vi.advanceTimersByTime(60_000);
  expect(flood()).toBe(MOST_A_MINUTE);
});

test("outside a request it is only logged", () => {
  outside = true;
  tell({ event: "drawing failed", at: "never ended", paid: false });
  expect(consoleError.mock.calls).toEqual([["event not sent to PostHog: no request to send it after"]]);
});
