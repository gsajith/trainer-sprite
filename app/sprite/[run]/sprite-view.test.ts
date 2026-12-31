// @vitest-environment happy-dom
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SpriteScreen } from "@/app/sprite-screen";
import type { SpriteReply } from "@/lib/sprite-api";
import { Below } from "./below";
import { SpriteView } from "./sprite-view";

vi.mock("@/app/sprite-screen", () => ({ SpriteScreen: vi.fn(() => null) }));
const fromBox = vi.hoisted(() => vi.fn(() => false));
vi.mock("@/app/machine/hand-over", () => ({ openedFromBox: fromBox }));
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

test("New photo leads to the home page, which starts with an empty spot", async () => {
  await open({ sprite: "data:," });
  screen().onNew();
  expect(router.push).toHaveBeenCalledWith("/");
});

test("the screen hears whether the sprite was opened from the box, as it was when the page came", async () => {
  fromBox.mockReturnValueOnce(true);
  await open({ sprite: "data:," });
  expect(screen().opened).toBe(true);
  expect(fromBox).toHaveBeenCalledWith("1");
  await act(async () => root.unmount());
  await open({ sprite: "data:," });
  expect(screen().opened).toBe(false);
});

test("a failed drawing leads its maker home with the message, and anybody else to no sprite", async () => {
  reply = { run: "1", state: "failed", error: "refused" };
  await open({});
  await hear();
  screen().onFailed!();
  expect(router.replace).toHaveBeenCalledWith("/");
  expect(sessionStorage.getItem("sprite-failed")).toBe("refused");
  await act(async () => root.unmount());
  await open({ mine: false });
  await hear();
  expect(router.refresh).toHaveBeenCalledOnce();
});

const MEMBER = { email: "ada@example.com", credits: 0, canBuy: true };
const DATE = `This sprite is saved until ${UNTIL}.`;
const SIGN_IN = "Sign in to save it to your account.";
test.each<[string, ComponentProps<typeof Below>, string[]]>([
  ["a guest who made it", { run: "1", until: UNTIL, account: "guest" }, [DATE, SIGN_IN, "Delete"]],
  ["a guest who didn't", { run: "1", until: UNTIL, account: "guest", theirs: true }, [DATE, "Make your own"]],
  ["a member who made it", { run: "1", account: MEMBER }, ["Delete"]],
  ["a member with one that their browser made and no account has", { run: "1", until: UNTIL, account: MEMBER }, [DATE, "Delete"]],
  ["a member with a guest's", { run: "1", until: UNTIL, account: MEMBER, theirs: true }, [DATE, "Make your own"]],
  ["a guest with an account's", { run: "1", account: "guest", theirs: true }, ["Make your own"]],
  ["its maker, signed out", { run: "1", account: "guest" }, ["Delete"]],
  ["its maker where nobody can sign in", { run: "1", until: UNTIL }, [DATE, "Delete"]],
])("under a finished sprite %s reads what is true for them", async (_, props, lines) => {
  await open({ sprite: "data:," });
  const html = renderToStaticMarkup(createElement(Below, props));
  const text = html.replace(/<script.*?<\/script>|<\/a>(?= to)/g, "").replace(/<[^>]+>/g, "\n").replaceAll("Sign in\n", "Sign in");
  expect(text.split("\n").filter(Boolean)).toEqual(lines);
  if (lines.includes(SIGN_IN)) expect(html).toContain('<a href="/sign-in?next=%2Fsprite%2F1">Sign in</a>'); // back to this sprite
});

test("the way home keeps the word about a payment that is still waited for", async () => {
  sessionStorage.setItem("attempt-paid", "");
  await open({ sprite: "data:," });
  screen().onNew();
  expect(router.push).toHaveBeenCalledWith("/?coins=wait");
});
