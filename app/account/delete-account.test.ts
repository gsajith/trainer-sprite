// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { redirect } from "next/navigation";
import { DeleteAccount } from "./delete-account";

const deleteAccount = vi.fn(async (): Promise<string | null> => null);
vi.mock("./actions", () => ({ deleteAccount: (...asked: []) => deleteAccount(...asked) }));

test("nothing is deleted when the browser's question is cancelled", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const body = document.createElement("div");
  await act(async () => createRoot(body).render(createElement(DeleteAccount, { email: "ada@example.com", credits: 7 })));
  const press = (yes: boolean) => {
    vi.stubGlobal("confirm", vi.fn(() => yes));
    return act(async () => body.querySelector("button")!.click());
  };
  await press(false);
  expect(confirm).toHaveBeenCalledOnce();
  expect(deleteAccount).not.toHaveBeenCalled();
  await press(true);
  expect(deleteAccount).toHaveBeenCalledExactlyOnceWith("ada@example.com", 7);
});

test("the notes of buying, which name the member, go with the account, and stay when it couldn't be deleted", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("confirm", () => true);
  sessionStorage.setItem("coins-wait", JSON.stringify({ by: "ada@example.com" }));
  const body = document.createElement("div");
  const root = createRoot(body);
  await act(async () => root.render(createElement(DeleteAccount, { email: "ada@example.com", credits: 7 })));
  const press = () => act(async () => body.querySelector("button")!.click());
  deleteAccount.mockResolvedValueOnce("That didn't work. Try again.");
  await press();
  expect(sessionStorage.length).toBe(1);
  deleteAccount.mockRejectedValueOnce(new Error("no answer"));
  await press();
  expect(sessionStorage.length).toBe(1);
  deleteAccount.mockImplementationOnce(async () => redirect("/account/deleted"));
  await expect(async () => await press()).rejects.toThrow("NEXT_REDIRECT"); // which the router takes on the site
  expect(sessionStorage.length).toBe(0);
});
