// @vitest-environment happy-dom
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { memberHere, sendWith } from "@/lib/visit";
import { save } from "./machine/saving";
import { Confirm } from "./sign-in/link/confirm";
import { SpriteScreen } from "./sprite-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("./sign-in/link/actions", () => ({ openLink: async () => {} }));

let told: unknown[];
let root: Root;
let host: HTMLElement;
beforeEach(() => {
  // The fake DOM's own rejects a promise that nobody has asked for when one is cancelled.
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, updatePlaybackRate: () => {}, finished: new Promise(() => {}) }), getAnimations: () => [] });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: (_, name) => (name === "measureText" ? () => ({ width: 100 }) : () => {}), set: () => true }) as never);
  told = [];
  sendWith((event, about) => void told.push(about ? [event, about] : event));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Screen = ComponentProps<typeof SpriteScreen>;
test.each<[string, Partial<Screen> & Pick<Screen, "state">, string]>([
  ["it draws", { state: { step: "ready" }, left: 1 }, "drawing"],
  ["it draws after a warning", { state: { step: "warned", warning: "unclear" }, left: 1 }, "drawing"],
  ["there is no coin", { state: { step: "ready" }, left: 0 }, "packs"],
  ["the photo is still looked at", { state: { step: "checking" }, left: 1 }, "nothing"],
  ["it draws already", { state: { step: "drawing" }, left: 1 }, "nothing"],
  ["sprites aren't available", { state: { step: "error", error: "unavailable" }, left: 1 }, "nothing"],
])("each press of the make key is an event of its own: %s", async (_when, props, leads_to) => {
  const onMake = vi.fn();
  await act(async () => root.render(createElement(SpriteScreen, { forSale: true, photo: "blob:photo", onPhoto: () => {}, onNew: () => {}, onMake, ...props })));
  told = [];
  const key = [...host.querySelectorAll("button")].find((one) => /Make my sprite|Continue anyway|One moment|Making/.test(one.textContent!))!;
  for (let i = 0; i < 2; i++) await act(async () => key.click());
  expect(told).toEqual([["make pressed", { leads_to }], ["make pressed", { leads_to }]]);
  expect(onMake).toHaveBeenCalledTimes(leads_to === "drawing" ? 2 : 0);
});

test("the share sheet is told apart from a plain save, and from one that was closed again", async () => {
  const files = { png: new File([], "a.png"), pngUrl: "blob:a" };
  const press = () => save({ preventDefault: () => {} } as never, files);
  await press();
  expect(told).toEqual([["sprite saved", { file: "png" }]]);
  told = [];
  const share = vi.fn(async () => {});
  vi.stubGlobal("navigator", { userAgent: "iPhone", canShare: () => true, share });
  await press();
  share.mockRejectedValue(new DOMException("closed", "AbortError"));
  await press();
  expect(told).toEqual(["share sheet opened", "sprite shared", "share sheet opened"]);
});

test.each([[null, 1], ["other@example.com", 0]])("the link of the email signs in who wasn't: %s", async (current, times) => {
  await act(async () => root.render(createElement(Confirm, { email: "ada@example.com", current, token: "t", next: "/" })));
  memberHere();
  expect(told).toEqual([]);
  await act(async () => host.querySelector("button")!.click());
  memberHere();
  expect(told).toEqual(Array(times).fill(["sign-in finished", { by: "email" }]));
});
