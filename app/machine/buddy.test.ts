// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Creature } from "@/lib/creatures";
import type { Pixels } from "@/lib/sticker";
import { BuddyScreen } from "../screens/buddy-screen";
import { readCreature } from "./picture";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock(import("./picture"), async (load) => ({ ...(await load()), readCreature: vi.fn() }));

const NAMES = ["mossy-pebble", "sunny-acorn", "tiny-noodle", "stormy-button", "sleepy-teacup"];
const dot: Pixels = { width: 1, height: 1, data: Uint8ClampedArray.of(1, 2, 3, 255) };
const fetched = vi.fn<typeof fetch>();
let still = true;
let run = 0;

beforeEach(() => {
  still = true;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: still, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal("ImageData", class {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ putImageData: () => {} } as never);
  vi.mocked(readCreature).mockReset().mockResolvedValue(dot);
  fetched.mockReset().mockImplementation(async () => Response.json({ results: NAMES.map((name, i) => ({ name, url: `/${i + 1}/` })) }));
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const creatures = (count: number): Creature[] => Array.from({ length: count }, (_, i) => ({ id: String(i + 1), name: NAMES[i % NAMES.length].replace("-", " ") }));

/** The line for the buddies, with its sheet open unless told otherwise. */
async function show(first: Creature[] = [], opened = true) {
  const body = document.body.appendChild(document.createElement("div"));
  const source = { list: `/list-${run++}`, pictures: "/{id}.png", others: "/other-{id}.png" };
  await act(async () => createRoot(body).render(createElement(BuddyScreen, { source, first })));
  const add = [...body.querySelectorAll("button")].find((one) => one.textContent === "+ Add a Pokémon")!;
  const sheet = () => body.querySelector("dialog");
  const page = {
    body, add, sheet,
    press: (key: HTMLElement) => act(async () => key.click()),
    key: (label: string) => sheet()!.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!,
    search: (words: string) =>
      act(async () => {
        const box = sheet()!.querySelector("input")!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, words);
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }),
    /** The keys of the list. */
    list: () => [...sheet()!.querySelectorAll<HTMLButtonElement>("[aria-busy] button")],
    names: () => page.list().map((one) => one.getAttribute("aria-label") ?? one.textContent),
    added: () => [...sheet()!.querySelectorAll("[aria-label=Added] li button:first-child")].map((one) => one.getAttribute("aria-label")),
  };
  if (opened) await page.press(add);
  return page;
}

test("the sheet shows every creature before a search, and after one each of its finds in both colors", async () => {
  const page = await show();
  expect(page.names()).toEqual(NAMES.map((name) => name.replace("-", " ")));
  await page.search("noo");
  expect(page.names()).toEqual(["tiny noodle", "tiny noodle, other color"]);
  expect([...page.sheet()!.querySelectorAll("[aria-busy] img")].map((one) => one.getAttribute("src"))).toEqual(["/3.png", "/other-3.png"]);
  await page.search("zzz");
  expect(page.sheet()!.querySelector("[role=status]")!.textContent).toBe("No match");
});

test("nothing is asked of the collection until the sheet is open, and one list does for all searches", async () => {
  const page = await show([], false);
  expect(fetched).not.toHaveBeenCalled();
  await page.press(page.add);
  for (const words of ["m", "mo", "s", ""]) await page.search(words);
  await page.press(page.key("Close"));
  expect(page.sheet()).toBeNull();
  await page.press(page.add);
  expect(page.names()).toHaveLength(5);
  expect(fetched).toHaveBeenCalledTimes(1);
});

test("a collection that can't be reached says so, and can be asked again", async () => {
  fetched.mockRejectedValueOnce(new Error("no connection"));
  const page = await show();
  const again = [...page.sheet()!.querySelectorAll("button")].find((one) => one.textContent === "Didn't load. Try again")!;
  expect(page.list()).toEqual([]);
  await page.press(again);
  expect(page.names()).toHaveLength(5);
});

test("creatures without a picture leave the list, and only many in a row count as a collection that can't be reached", async () => {
  fetched.mockImplementation(async () => Response.json({ results: Array.from({ length: 30 }, (_, i) => ({ name: `${i < 8 ? "sunny" : "tiny"}-acorn`, url: `/${i + 1}/` })) }));
  const page = await show();
  const send = (type: string, of: (i: number) => boolean) => act(async () => page.sheet()!.querySelectorAll("[aria-busy] img").forEach((one, i) => of(i) && one.dispatchEvent(new Event(type))));
  await page.search("sunny"); // eight, each in two colors
  await send("error", () => true);
  const again = [...page.sheet()!.querySelectorAll("button")].find((one) => one.textContent === "Didn't load. Try again")!;
  expect(again.inert).toBe(true);
  await page.search("");
  expect(page.names()).toHaveLength(22);
  await send("load", (i) => i === 0);
  await send("error", (i) => i > 0 && i < 13);
  expect(page.names()).toHaveLength(10);
  await send("error", (i) => i === 1);
  expect(again.inert).toBe(false);
});

test("the sheet stays open after a choice, takes the same creature twice, and says who is added", async () => {
  const page = await show();
  await page.press(page.list()[0]);
  await page.press(page.list()[0]);
  await page.search("acorn");
  await page.press(page.list()[1]);
  expect(page.added()).toEqual(["Select mossy pebble", "Select mossy pebble", "Select sunny acorn, other color"]);
  expect(page.add.getAttribute("aria-label")).toBe("Add a Pokémon. Added: mossy pebble, mossy pebble, sunny acorn, other color");
});

test("at six the search gives way to the limit and the list can't be pressed, until one is removed", async () => {
  const page = await show(creatures(5));
  const list = () => page.sheet()!.querySelector("[aria-busy]")!;
  expect(list().hasAttribute("inert")).toBe(false);
  await page.press(page.list()[0]);
  expect(page.added()).toHaveLength(6);
  expect(page.sheet()!.textContent).toContain("Maximum 6 Pokémon");
  expect(page.sheet()!.querySelector("input")).toBeNull();
  expect(list().hasAttribute("inert")).toBe(true);
  await page.press(page.key("Remove tiny noodle"));
  expect(page.added()).toHaveLength(5);
  expect(page.added()).not.toContain("Select tiny noodle");
  expect(page.sheet()!.querySelector("input")).not.toBeNull();
  expect(list().hasAttribute("inert")).toBe(false);
});

test("an added one whose picture didn't load is asked for again by its own key, and any other key selects and closes", async () => {
  vi.mocked(readCreature).mockResolvedValueOnce(undefined);
  const page = await show(creatures(2));
  expect(page.added()).toEqual(["mossy pebble didn't load. Try again", "Select sunny acorn"]);
  await page.press(page.key("mossy pebble didn't load. Try again"));
  expect(page.added()).toEqual(["Select mossy pebble", "Select sunny acorn"]);
  await page.press(page.key("Select mossy pebble"));
  expect(page.sheet()).toBeNull();
});

test("the carousel turns the shortest way to the selected one, and with reduced motion not at all", async () => {
  const turned = vi.fn();
  HTMLElement.prototype.animate = turned;
  const page = await show(creatures(5)); // the fifth is selected
  const select = async (name: string) => (await page.press(page.sheet() ? page.key(name) : page.add), page.sheet() && (await page.press(page.key(name))));
  await page.press(page.key("Select mossy pebble"));
  expect(turned).not.toHaveBeenCalled();
  still = false;
  await select("Select tiny noodle");
  expect(turned).toHaveBeenCalledTimes(5); // each picture
  expect(turned.mock.lastCall![0]).toHaveLength(3); // two places on
  turned.mockClear();
  await select("Select sleepy teacup");
  await select("Select mossy pebble");
  expect(turned.mock.lastCall![0]).toHaveLength(2); // from the last to the first is one place
});
