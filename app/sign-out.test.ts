// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { AccountMenu } from "./account";

const [replace, refresh, signOut] = [vi.fn(), vi.fn(), vi.fn(async () => ({ error: null as unknown }))];
let path = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }), usePathname: () => path, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut: () => signOut() } }));

test("signing out reads the page again, and leads from the account page straight to signing in", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const press = async (at: string) => {
    for (const mock of [replace, refresh]) mock.mockClear();
    path = at;
    const body = document.createElement("div");
    const root = createRoot(body);
    await act(async () => root.render(createElement(AccountMenu, { account: { email: "ada@example.com", credits: 1, canBuy: true } })));
    await act(async () => [...body.querySelectorAll("button")].find((one) => one.textContent === "Sign out")!.click());
    await act(async () => root.unmount());
    return [replace.mock.calls, refresh.mock.calls.length];
  };
  expect(await press("/")).toEqual([[], 1]);
  expect(await press("/account")).toEqual([[["/sign-in?next=/account"]], 1]);
  signOut.mockResolvedValueOnce({ error: true });
  expect(await press("/account")).toEqual([[], 0]);
});
