// @vitest-environment happy-dom
import { act, type ComponentProps, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SpriteScreen, type State } from "./sprite-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
// They paint on a canvas, which the fake DOM doesn't have.
vi.mock("./lineup/scene", () => ({ Scene: () => null }));
vi.mock("./lineup/edge", () => ({ Edge: () => null }));
vi.mock("./machine/coin", async (original) => ({ ...(await original<object>()), drawCoin: () => {} }));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const READY: State = { step: "ready" };
const EARLIER_FAILED: State = { step: "ready", earlierFailed: true };
const EARLIER_DONE: State = { step: "done", run: "1", sprite: "data:,", scaled: "data:,", chosen: false, saved: false };

test.each([["the machine's key", READY], ["the button after an earlier one that failed", EARLIER_FAILED], ["the button beside an earlier sprite", EARLIER_DONE]])("after a failed drawing from %s the coin that came back is on the key, with another photo too", async (_from, from) => {
  const body = document.createElement("div");
  const root = createRoot(body);
  const show = (more: Partial<ComponentProps<typeof SpriteScreen>>) =>
    act(async () => root.render(createElement(SpriteScreen, { pairs: [], state: READY, photo: "blob:photo", usesCredit: true, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {}, ...more })));
  await show({ state: from, left: 1 });
  await act(async () => [...body.querySelectorAll("button")].find((one) => one.textContent!.startsWith("Make my sprite"))!.click());
  await show({ state: { step: "drawing", chosen: true }, left: 0 });
  await show({ state: { step: "error", error: "failed" }, left: 0, cameBack: true });
  await act(() => vi.advanceTimersByTimeAsync(20_000)); // the machine is back at rest
  expect(body.textContent).toContain("Costs 1 coin");
  await show({ photo: "blob:another", left: 0, cameBack: true });
  expect(body.textContent).toContain("Costs 1 coin");
  await show({ photo: "blob:another", left: 0 }); // the page has been read again, and another tab has spent it
  expect(body.textContent).not.toContain("Costs 1 coin");
});
