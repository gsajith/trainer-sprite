import { expect, test, vi } from "vitest";
import { ask } from "./sprite-maker";

vi.mock("@/lib/shrink", () => ({ shrink: async (file: Blob) => file }));

test.each([[true, "1"], [false, null]])("a start may use a credit only when the press was for one: %s", async (mayPay, sent) => {
  vi.stubGlobal("sessionStorage", { setItem: () => {}, removeItem: () => {} });
  const fetch = vi.fn(async (_url: string, init: RequestInit) => Response.json({ run: new Headers(init.headers).get("x-run"), state: "running" }));
  vi.stubGlobal("fetch", fetch);
  expect(await ask(new File(["a photo"], "me.jpg"), false, mayPay)).toMatchObject({ step: "drawing", chosen: true });
  expect(new Headers(fetch.mock.lastCall![1].headers).get("x-credit")).toBe(sent);
});
