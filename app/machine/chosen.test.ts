// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { Chosen } from "./chosen";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
/** Gives every element of this kind a size, which happy-dom has none of. */
const sized = (kind: { prototype: object }, sizes: Record<string, number>) => {
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(kind.prototype, name, { configurable: true, value });
};

// lib/posthog.test.ts holds that a recording leaves a picture's style out.
test("the crop is on the picture, and on nothing that a visit's recording holds", async () => {
  sized(HTMLElement, { offsetWidth: 300, offsetHeight: 132 });
  sized(HTMLImageElement, { naturalWidth: 750, naturalHeight: 1000 });
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(createElement(Chosen, { photo: "blob:me", person: { top: 0.9, bottom: 1, left: 0.4, right: 0.6 } })));
  const picture = host.querySelector("img")!;
  expect(picture.style.objectPosition).toBe("50% 100%");
  picture.remove();
  expect(host.innerHTML).not.toMatch(/position|%/);
  host.querySelector("span")!.prepend(picture);
  await act(async () => root.unmount());
});
