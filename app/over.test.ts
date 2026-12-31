// @vitest-environment happy-dom
import { act, type ComponentType, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";
import { GoBack } from "./go-back";
import { Over, Page } from "./over";

let path = "/";
const back = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => path, useRouter: () => ({ back }) }));
/** How far each thing that moved came from or went to. */
const moves: string[] = [];
let still = false;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: still }));
  Object.assign(Element.prototype, {
    getAnimations: () => [],
    animate(this: Element, { translate }: { translate: string[] }) {
      moves.push(`${this.id} ${translate.join(" to ")}`);
      const move = { onfinish: () => {} };
      queueMicrotask(() => move.onfinish());
      return move;
    },
  });
  document.body.innerHTML = "";
  back.mockClear();
});

const Home = () => {
  const [photo, setPhoto] = useState("none");
  return createElement("main", { id: "home" }, createElement("button", { onClick: () => setPhoto("chosen") }, photo));
};
const policy = (name: string) => createElement(Over as ComponentType<{ path: string }>, { key: name, path: `/${name}` }, createElement("main", { id: name }, createElement(GoBack)));

async function site() {
  const body = document.body.appendChild(document.createElement("div"));
  const root = createRoot(body);
  /** The site as it is at that address. Next.js leaves the last policy page in its slot on the way home. */
  const go = async (to: string, slot = to) => {
    path = to;
    moves.length = 0;
    await act(async () => root.render([createElement(Page as ComponentType, { key: "page" }, createElement(Home)), createElement("div", { key: "policy" }, slot === "/" ? null : policy(slot.slice(1)))]));
    return { moves: [...moves], covered: "covered" in document.getElementById("page")!.dataset, inert: document.getElementById("page")!.inert, over: [...body.querySelectorAll("main")].map(({ id }) => id).filter((id) => id !== "home") };
  };
  await go("/");
  return { go, photo: body.querySelector("button")! };
}

test("a policy page lies over the page, which keeps its photo and gets its focus back", async () => {
  still = false;
  const { go, photo } = await site();
  await act(async () => photo.click());
  photo.focus();
  expect(await go("/privacy")).toEqual({ moves: ["privacy 56px to 0px", "home 0px to -56px"], covered: true, inert: true, over: ["privacy"] });
  expect(document.activeElement).not.toBe(photo);
  expect(await go("/terms")).toMatchObject({ moves: expect.arrayContaining(["terms 56px to 0px", "privacy 0px to -56px"]), covered: true, over: ["terms"] });
  expect(await go("/privacy")).toMatchObject({ moves: expect.arrayContaining(["privacy -56px to 0px", "terms 0px to 56px"]), covered: true, over: ["privacy"] });
  expect(await go("/", "/privacy")).toEqual({ moves: ["privacy 0px to 56px", "home -56px to 0px"], covered: false, inert: false, over: [] });
  expect([photo.isConnected, photo.textContent, document.activeElement]).toEqual([true, "chosen", photo]);
});

test("when what had the focus is gone, the keyboard goes on from the page", async () => {
  still = true;
  const { go, photo } = await site();
  photo.focus();
  await go("/privacy");
  photo.remove();
  await go("/");
  expect(document.activeElement).toBe(document.getElementById("home"));
});

test("nothing moves for somebody who asked for that, nor after a swipe back that the browser has shown", async () => {
  still = true;
  const { go } = await site();
  expect((await go("/privacy")).moves).toEqual([]);
  expect(await go("/")).toMatchObject({ moves: [], covered: false });
  still = false;
  await go("/privacy");
  dispatchEvent(Object.assign(new Event("popstate"), { hasUAVisualTransition: true }));
  expect(await go("/")).toMatchObject({ moves: [], covered: false });
});

test("the Back key goes back once, however often it is pressed", async () => {
  still = true;
  const { go } = await site();
  await go("/privacy");
  const key = document.querySelector<HTMLElement>("#privacy a")!;
  await act(async () => (key.click(), key.click()));
  expect(back).toHaveBeenCalledOnce();
});

/** The site on its own pages, each with the Back key. `how` is what led to the last one. */
async function backAfter(how: "link" | "history" | "straight") {
  still = true;
  vi.resetModules(); // as a full load, such as the one after the checkout
  const [{ Page: NewPage }, { GoBack: Key }] = [await import("./over"), await import("./go-back")];
  const body = document.body.appendChild(document.createElement("div"));
  const root = createRoot(body);
  const go = async (to: string) => {
    path = to;
    await act(async () => root.render(createElement(NewPage as ComponentType, null, createElement("main", { key: to }, createElement(Key)))));
  };
  if (how !== "straight") await go("/account");
  if (how === "history") window.dispatchEvent(new PopStateEvent("popstate"));
  await go("/coins");
  let home = false;
  body.addEventListener("click", (event) => {
    home = !event.defaultPrevented;
    event.preventDefault();
  });
  await act(async () => body.querySelector("a")!.click());
  expect(body.querySelector("a")!.getAttribute("href")).toBe("/");
  await act(async () => root.unmount());
  return { steps: back.mock.calls.length, home };
}

test("from the account page to the coins page, Back leads to the account page", async () => {
  expect(await backAfter("link")).toEqual({ steps: 1, home: false });
});

test.each(["straight", "history"] as const)("Back never leads to the payment page: it goes home when the page before isn't known (%s)", async (how) => {
  expect(await backAfter(how)).toEqual({ steps: 0, home: true });
});
