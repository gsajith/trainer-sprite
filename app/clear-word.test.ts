// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";
import { clearWord } from "./clear-word";

test("the word goes once the router listens to the history, and nothing else of an address does", async () => {
  history.replaceState(null, "", "/?coins=wait&attempt=1");
  clearWord("/");
  await Promise.resolve();
  expect(location.search).toBe("");
  history.replaceState(null, "", "/?coins=added");
  const byItself = vi.spyOn(history, "replaceState");
  clearWord("/");
  expect(byItself).not.toHaveBeenCalled(); // still within the page's first effects
  await Promise.resolve();
  expect(location.search).toBe("");
  for (const other of ["/privacy", "/?x=1"]) {
    history.replaceState(null, "", other);
    clearWord("/");
    await Promise.resolve();
    expect(location.pathname + location.search).toBe(other);
  }
});
