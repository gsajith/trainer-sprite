// @vitest-environment happy-dom
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Account } from "@/app/account";
import { SpriteScreen } from "@/app/sprite-screen";
import type { SpriteReply } from "@/lib/sprite-api";
import { Below } from "./below";
import { SpriteView } from "./sprite-view";

vi.mock("@/app/sprite-screen", () => ({ SpriteScreen: vi.fn(() => null) }));
vi.mock("./actions", () => ({}));
const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/sprite/1", useSearchParams: () => new URLSearchParams() }));

const UNTIL = "January 26, 2027";
let reply: SpriteReply;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async () => ({ status: 200, json: async () => reply }));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  sessionStorage.clear();
  for (const mock of Object.values(router)) mock.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const screen = () => vi.mocked(SpriteScreen).mock.lastCall![0];
async function open(more: Partial<ComponentProps<typeof SpriteView>>) {
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(SpriteView, { run: "1", until: UNTIL, mine: true, ...more })));
}
const hear = () => act(() => vi.advanceTimersByTimeAsync(2000));

test.each([true, false])("a drawing becomes its sprite on the same page, for its maker: %s", async (mine) => {
  reply = { run: "1", state: "done", sprite: "data:,", scaled: "data:,", until: UNTIL };
  await open({ mine });
  expect(screen()).toMatchObject({ theirs: !mine, state: { step: "drawing" } });
  await hear();
  expect(screen().state).toMatchObject({ step: "done", until: UNTIL });
  expect(router.refresh).not.toHaveBeenCalled();
});

test("New photo leads to the home page with an empty spot", async () => {
  await open({ sprite: "data:," });
  screen().onNew();
  expect(router.push).toHaveBeenCalledWith("/");
  expect(sessionStorage.getItem("home-starts")).toBe("");
});

test("a failed drawing leads its maker home with the message, and anybody else to no sprite", async () => {
  reply = { run: "1", state: "failed", error: "refused" };
  await open({});
  await hear();
  screen().onFailed!();
  expect(router.replace).toHaveBeenCalledWith("/");
  expect(sessionStorage.getItem("home-starts")).toBe("refused");
  await act(async () => root.unmount());
  await open({ mine: false });
  await hear();
  expect(router.refresh).toHaveBeenCalledOnce();
});

const MEMBER: Account = { email: "ada@example.com", credits: 1, canBuy: true };
test.each<[string, Account | undefined, boolean, string[]]>([
  ["a guest who made it", "guest", false, ["saved until", "Sign in", "Delete"]],
  ["a member who made it", MEMBER, false, ["Delete"]],
  ["its maker while nobody can sign in", undefined, false, ["saved until", "Delete"]],
  ["another guest", "guest", true, ["saved until", "Make your own"]],
  ["another member", MEMBER, true, ["Make your own"]],
])("under a finished sprite %s sees what is theirs to know and do", async (_, account, theirs, sees) => {
  await open({ sprite: "data:," });
  const html = renderToStaticMarkup(createElement(Below, { run: "1", until: UNTIL, theirs, account }));
  expect(["saved until", "Sign in", "Delete", "Make your own"].filter((words) => html.includes(words))).toEqual(sees);
});
