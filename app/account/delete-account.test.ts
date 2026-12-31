// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { DeleteAccount } from "./delete-account";

const deleteAccount = vi.fn(async () => null);
vi.mock("./actions", () => ({ deleteAccount: (...asked: []) => deleteAccount(...asked) }));

test("nothing is deleted when the browser's question is cancelled", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const body = document.createElement("div");
  await act(async () => createRoot(body).render(createElement(DeleteAccount, { email: "ada@example.com", credits: 7 })));
  const press = (yes: boolean) => {
    vi.stubGlobal("confirm", vi.fn(() => yes));
    return act(async () => body.querySelector("button")!.click());
  };
  sessionStorage.setItem("coins-wait", JSON.stringify({ by: "ada@example.com" }));
  await press(false);
  expect(sessionStorage.length).toBe(1);
  expect(confirm).toHaveBeenCalledOnce();
  expect(deleteAccount).not.toHaveBeenCalled();
  await press(true);
  expect(deleteAccount).toHaveBeenCalledExactlyOnceWith("ada@example.com", 7);
  expect(sessionStorage.length).toBe(0); // the notes of buying name the member
});
