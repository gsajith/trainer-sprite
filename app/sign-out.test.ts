// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { chosenPhoto, choosePhoto } from "@/lib/kept-photo";
import { AccountMenu } from "./account";

const PHOTO = { file: new File([], "me.jpg"), by: "ada@example.com" };
const [replace, refresh, signOut] = [vi.fn(), vi.fn(), vi.fn(async () => ({ error: null as unknown }))];
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh }), usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut: () => signOut() } }));

test("signing out reads the page again, and leads from the account page straight to signing in", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const press = async (at: string) => {
    for (const mock of [replace, refresh]) mock.mockClear();
    history.replaceState(null, "", at);
    const body = document.body.appendChild(document.createElement("div"));
    body.addEventListener("click", (event) => event.preventDefault());
    const root = createRoot(body);
    await act(async () => root.render(createElement(AccountMenu, { account: { email: "ada@example.com", credits: 1, canBuy: true } })));
    await act(async () => [...body.querySelectorAll("button")].find((one) => one.textContent === "Sign out")!.click());
    await act(async () => root.unmount());
    body.remove();
    return [replace.mock.calls, refresh.mock.calls.length];
  };
  for (const note of ["coins-wait", "credits-before", "from-pack-keys", "left-coins-page", "photo"]) sessionStorage.setItem(note, "ada@example.com");
  choosePhoto(PHOTO);
  sessionStorage.setItem("photo-coins-page", "ada@example.com data:");
  expect(await press("/")).toEqual([[], 1]);
  expect(sessionStorage.length).toBe(0); // the notes of buying name the member
  expect(chosenPhoto(PHOTO.by)).toBeUndefined();
  expect(await press("/account")).toEqual([[["/sign-in?next=/account"]], 1]);
  // Who has left the account page before the answer is there stays where they went, and so does who has pressed a link that still loads.
  const during = (what: () => void) => signOut.mockImplementationOnce(async () => (what(), { error: null }));
  during(() => history.replaceState(null, "", "/"));
  expect(await press("/account")).toEqual([[], 1]);
  during(() => document.querySelector<HTMLElement>("a[href='/coins']")!.click());
  expect(await press("/account")).toEqual([[], 1]);
  signOut.mockResolvedValueOnce({ error: true });
  expect(await press("/account")).toEqual([[], 0]);
});

test.each([["guest", 0], ["ada@example.com", 1]])("on any page a member's photo and notes of buying go once %s is here", async (visitor, left) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sessionStorage.clear();
  sessionStorage.setItem("coins-wait", JSON.stringify({ by: "ada@example.com" }));
  choosePhoto(); // the page has just loaded
  sessionStorage.setItem("photo-coins-page", "ada@example.com data:image/jpeg;base64,YQ==");
  history.replaceState(null, "", "/privacy");
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(AccountMenu, { account: visitor === "guest" ? visitor : { email: visitor, credits: 1, canBuy: true } })));
  expect(sessionStorage.length).toBe(left);
  expect(chosenPhoto(PHOTO.by)).toEqual(left ? { file: expect.any(File), by: PHOTO.by } : undefined);
  await act(async () => root.unmount());
});
