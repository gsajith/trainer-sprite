// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ComponentProps, createElement } from "react";
import { createRoot } from "react-dom/client";
import sharp from "sharp";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CANVASES, fakeSprite, type Shape } from "@/lib/fake-sprite";
import { spriteSize } from "@/lib/sprite-size";
import { AccountView } from "./account/account-view";
import { dashes } from "./machine/chosen";
import { EXAMPLES } from "./machine/input";
import { SpriteView } from "./sprite/[run]/sprite-view";
import { SpriteScreen, type State } from "./sprite-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
// These need a canvas, which the fake DOM doesn't have.
vi.mock("./lineup/edge", () => ({ Edge: () => null }));
vi.mock("./machine/coin", async (original) => ({ ...(await original<object>()), drawCoin: () => {} }));
vi.mock("./machine/name", () => ({ Name: () => null }));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const READY: State = { step: "ready" };
const EARLIER_FAILED: State = { step: "ready", earlierFailed: true };
const EARLIER_DONE: State & { step: "done" } = { step: "done", run: "1", sprite: "data:,", scaled: "data:,", chosen: false, saved: false };

test.each([["the machine's key", READY], ["the button after an earlier one that failed", EARLIER_FAILED], ["the button beside an earlier sprite", EARLIER_DONE]])("after a failed drawing from %s what came back is counted on the key, with another photo too", async (_from, from) => {
  const body = document.createElement("div");
  const root = createRoot(body);
  const show = (more: Partial<ComponentProps<typeof SpriteScreen>>) =>
    act(async () => root.render(createElement(SpriteScreen, { state: READY, photo: "blob:photo", forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {}, ...more })));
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

test.each([["is ready", EARLIER_DONE, "Your sprite from earlier is ready."], ["failed", EARLIER_FAILED, "The one you started earlier didn't work."]])("a press while an earlier sprite is made uses no coin, and the machine is ready again once that one %s", async (_end, end, words) => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  const page = await open(READY);
  await act(async () => page.key("Make my sprite")!.click());
  await page.show({ step: "checking" });
  await page.show({ step: "drawing", run: "1", chosen: false });
  expect(page.stage()).toBe("blank"); // "pressed" is the coin's
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(page.stage()).toBe("waiting");
  expect(page.text()).toContain("Finishing your earlier sprite first.");
  expect(page.text()).toContain("1 coin");

  await page.show(end);
  expect(page.stage()).toBe("closing");
  expect(page.text()).toContain("Finishing your earlier sprite first."); // on its way out
  expect(page.strip()).toBe(words);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(page.stage()).toBeNull();
  await act(async () => page.key("Make my sprite")!.click());
  expect(page.onMake).toHaveBeenCalledTimes(2);
});

test("after a reload the wait has no way to buy or choose, and a failure leads back to the empty spot with the coin", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  const more = { photo: undefined, left: 0, onBuying: () => {} };
  const page = await open({ step: "drawing", run: "1", chosen: true }, more);
  expect(page.stage()).toBe("waiting");
  expect(page.key("+Yours")!.hasAttribute("inert")).toBe(true);
  expect(page.text()).toContain("0 coins");
  expect(page.text()).not.toContain("Need coins?");

  await page.show({ step: "error", error: "failed" }, { left: 1 });
  expect(page.stage()).toBe("closing");
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(page.stage()).toBeNull();
  expect(page.strip()).toBe("Failed to render the sprite.Please try again.");
  expect(page.key("+Yours")!.hasAttribute("inert")).toBe(false);
  expect(page.key("Choose a photo")).toBeDefined();
  expect(page.text()).toContain("1 coin");
});

/** The home page with a photo, one state after the other. */
async function open(first: State, more: Partial<ComponentProps<typeof SpriteScreen>> = {}) {
  const body = document.createElement("div");
  const root = createRoot(body);
  const onMake = vi.fn();
  const show = (state: State, now: typeof more = {}) =>
    act(async () => root.render(createElement(SpriteScreen, { state, photo: "blob:photo", left: 1, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake, ...more, ...now })));
  await show(first);
  return {
    show,
    onMake,
    key: (label: string) => [...body.querySelectorAll("button")].find((one) => one.textContent!.startsWith(label)),
    text: () => body.querySelector("[data-machine]")!.textContent,
    strip: () => body.querySelector('[role="alert"]')!.textContent,
    stage: () => body.querySelector("[data-machine]")!.getAttribute("data-stage"),
  };
}

test("of several photos, chosen or dropped, only the first goes any further", async () => {
  const body = document.createElement("div");
  const onPhoto = vi.fn();
  await act(async () => createRoot(body).render(createElement(SpriteScreen, { state: READY, left: 1, forSale: true, onPhoto, onNew: () => {}, onMake: () => {} })));
  const files = ["first", "second", "third"].map((name) => new File([name], `${name}.jpg`, { type: "image/jpeg" }));

  const input = body.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(input.multiple).toBe(true);
  Object.defineProperty(input, "files", { value: files });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  expect(onPhoto.mock.calls).toEqual([[files[0]]]);

  await act(async () => body.querySelector("main")!.dispatchEvent(Object.assign(new Event("drop", { bubbles: true }), { dataTransfer: { files } })));
  expect(onPhoto.mock.calls).toEqual([[files[0]], [files[0]]]);
});

test("the coin goes in once the photo is found fine, not while it is looked at", async () => {
  const page = await open(READY);
  await act(async () => page.key("Make my sprite")!.click());
  await page.show({ step: "checking" });
  const key = page.key("One moment...")!;
  expect(key.getAttribute("aria-disabled")).toBe("true");
  await act(async () => key.click());
  expect(page.onMake).toHaveBeenCalledTimes(1);
  expect(page.key("Change")!.hasAttribute("inert")).toBe(true);
  expect(page.stage()).toBeNull();
  await page.show({ step: "drawing", chosen: true });
  expect(page.stage()).toBe("pressed");
});

test("a saved sprite goes through the machine too", async () => {
  const page = await open({ step: "checking" });
  await page.show({ step: "done", run: "1", sprite: "data:,", scaled: "data:,", chosen: true, saved: true });
  expect(page.stage()).toBe("pressed");
});

test.each<[State & { step: "warned" }, string]>([
  [{ step: "warned", warning: "several-people" }, "There's more than one personWe're not good at drawing more than one person yet."],
  [{ step: "warned", warning: "not-whole" }, "We can't see all of youWe recommend full body photos. Otherwise we don't know your full outfit."],
  [{ step: "warned", warning: "unclear" }, "This photo may be hard to drawWe recommend a bright, sharp photo of you standing and facing the camera."],
])("%o can be gone on with, or another photo chosen", async (state, words) => {
  const page = await open({ step: "checking" });
  await page.show(state);
  expect(page.strip()).toBe(words);
  expect(page.stage()).toBeNull();
  expect(page.key("Choose another photo")).toBeDefined();
  const goOn = page.key("Continue anyway")!;
  expect(goOn.textContent).toContain("Costs 1 coin");
  await act(async () => goOn.click());
  expect(page.onMake).toHaveBeenCalledTimes(1);
});

test.each<[State, string, string]>([
  [{ step: "error", error: "refused" }, "We couldn't use that photoTry a clear photo of one adult.", "Choose a photo"],
  [{ step: "error", error: "unchecked" }, "Failed to render the sprite.Please try again.", "Make my sprite"],
  [{ step: "error", error: "free-used" }, "The free sprite is used up.This one costs 1 coin.", "Make my sprite"],
  [{ step: "error", error: "too-many" }, "Our servers are overloaded right now, try again in a bit!", "Make my sprite"],
  [{ step: "error", error: "photo-limit", wait: 20 }, "Too many photos at once.Try again in 1 minute.", "Make my sprite"],
  [{ step: "error", error: "photo-limit", wait: 700 }, "Too many photos at once.Try again in 12 minutes.", "Make my sprite"],
  [{ step: "error", error: "photo-limit", wait: 3600 }, "Too many photos at once.Try again in 1 hour.", "Make my sprite"],
  [{ step: "error", error: "photo-limit", wait: 3700 }, "Too many photos at once.Try again in 2 hours.", "Make my sprite"],
])("%o says %s", async (state, words, key) => {
  const page = await open({ step: "checking" });
  await page.show(state);
  expect(page.strip()).toBe(words);
  expect(page.key(key)).toBeDefined();
});

test("with group sprites on, a refusal and the warning about several people have words of their own, and the other warnings don't", async () => {
  const page = await open({ step: "checking" }, { groups: true });
  await page.show({ step: "error", error: "refused" });
  expect(page.strip()).toBe("We couldn't use that photoTry a clear photo of the people you want drawn.");
  await page.show({ step: "warned", warning: "several-people" });
  expect(page.strip()).toBe("There's more than one personSprites get less detailed with more people.");
  expect(page.key("Continue anyway")).toBeDefined();
  await page.show({ step: "warned", warning: "unclear" });
  expect(page.strip()).toBe("This photo may be hard to drawWe recommend a bright, sharp photo of you standing and facing the camera.");
});

test("a failure from before the check had fewer cases is still told", async () => {
  const page = await open({ step: "error", error: "no-person" as "refused" });
  expect(page.strip()).toContain("We couldn't use that photo");
});

const address = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;

test.each(Object.keys(CANVASES) as Shape[])("every screen takes the size of the %s sprite", async (shape) => {
  vi.stubGlobal("Image", class {}); // it never loads, because the fake DOM has no canvas to read it with
  const sprite = address((await fakeSprite(shape)).sprite);
  const { width, height } = CANVASES[shape];
  const body = document.createElement("div");
  const root = createRoot(body);
  const style = (selector: string) => {
    const { style } = body.querySelector<HTMLElement>(selector)!;
    return [style.getPropertyValue("--columns"), style.getPropertyValue("--rows")];
  };
  // The outline of 1 and the shadow's 2 on every side, and ten pixels for each.
  const large = `viewBox="0 0 ${(width + 6) * 10} ${(height + 6) * 10}"`;
  const files: Blob[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((file) => `blob:${files.push(file as Blob)}`);
  /** With nothing behind the sprite, the scene before the first. */
  const isSaved = async (size: string) => {
    files.length = 0;
    await act(async () => body.querySelector<HTMLElement>('[aria-label="Scene before"]')!.click());
    await vi.waitFor(async () => {
      await act(async () => {}); // draws what came in meanwhile: the sprite is read first
      expect(await files.findLast(({ type }) => type === "image/svg+xml")?.text()).toContain(size);
    });
  };

  await act(async () => root.render(createElement(SpriteView, { run: "1", sprite, until: "January 26, 2027", mine: true })));
  await isSaved(large);

  const screen = createElement(SpriteScreen, { state: { ...EARLIER_DONE, sprite, chosen: true }, photo: "blob:photo", forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} });
  await act(async () => root.render(screen));
  await isSaved(large);

  await act(async () => root.render(createElement(AccountView, { email: "ada@example.com", credits: 1, canBuy: true, sprites: [{ run: "1", sprite, made: "December 27" }] })));
  expect(style("li img")).toEqual([String(width), String(height)]);
});

test.each([[256, 128, "true"], [128, 192, "true"], [144, 96, "false"], [80, 80, "false"]])("the account list smooths a %i x %i sprite where its pixels are too small: %s", async (width, height, over) => {
  const sprite = address(await sharp({ create: { width, height, channels: 4, background: "red" } }).png().toBuffer());
  const body = document.createElement("div");
  act(() => createRoot(body).render(createElement(AccountView, { email: "ada@example.com", credits: 1, canBuy: true, sprites: [{ run: "1", sprite, made: "December 27" }] })));
  expect(body.querySelector<HTMLElement>("li img")!.dataset.over).toBe(over);
});

test("a member's coins are in the header of a sprite's own page, which has no slot to show them", () => {
  vi.stubGlobal("Image", class {}); // it never loads, because the fake DOM has no canvas to read it with
  const body = document.createElement("div");
  const account = { email: "ada@example.com", credits: 7, canBuy: true };
  act(() => createRoot(body).render(createElement(SpriteView, { run: "1", sprite: "data:,", until: "January 26, 2027", mine: true, account })));
  expect(body.querySelector("header button")!.textContent).toBe("7 coins");
});

test("a chosen photo has the line that the spot's dashes grow into, and an empty spot keeps its own", async () => {
  const body = document.createElement("div");
  const root = createRoot(body);
  const lines = async (photo?: string) => {
    await act(async () => root.render(createElement(SpriteScreen, { state: READY, photo, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} })));
    return body.querySelectorAll("[data-photo]:not([data-leaves=true]) rect[pathLength]");
  };
  expect(await lines()).toHaveLength(0);
  expect(body.querySelectorAll("rect[pathLength]")).toHaveLength(1); // its own dashes
  const [line] = await lines("blob:photo");
  expect(line).toBeDefined();
  expect((await lines("blob:another"))[0]).toBe(line); // the same one, so it doesn't start again
  expect(await lines()).toHaveLength(0);
  expect(body.querySelector("[data-photo][data-leaves=true] img")!.getAttribute("src")).toBe("blob:another"); // it leaves the way it came
});

test.each([[125.5, 246, 100], [94, 214.5, 82], [70.65, 176, 64]])("a spot of %d x %d has whole pairs of a dash and a gap", (width, height, count) => {
  expect(dashes(width, height)).toBe(count);
});

test("the examples on the machine have the size of their files", () => {
  for (const { name, width, height } of EXAMPLES) expect({ width, height }).toEqual(spriteSize(address(readFileSync(`public/examples/${name}/sprite.png`))));
});

test("the slot shows where a coin is missing once none is left, and already under the last one as it goes in", async () => {
  for (const [left, missing, coin] of [[0, 1, false], [1, 1, true], [2, 0, true]] as const) {
    const body = document.createElement("div");
    await act(async () => createRoot(body).render(createElement(SpriteScreen, { state: { step: "drawing", chosen: true }, photo: "blob:photo", left, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} })));
    const slot = body.querySelector("[data-machine] canvas[width]")!.parentElement!;
    expect(slot.querySelectorAll("svg")).toHaveLength(missing);
    expect([...slot.querySelectorAll("canvas")].at(-1)!.hidden).toBe(!coin);
  }
});

test("with nothing left the make key opens the pack keys and sends nothing, and Back returns to it", async () => {
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {} }) });
  const onBuying = vi.fn();
  const page = await open(READY, { left: 0, onBuying });
  await act(async () => page.key("Make my sprite")!.click());
  expect(onBuying).toHaveBeenLastCalledWith(true, "make key");
  expect(page.onMake).not.toHaveBeenCalled();

  const shop = await open(READY, { left: 0, onBuying, buying: true });
  expect(shop.key("Make my sprite")).toBeUndefined();
  expect(shop.key("Change")!.hasAttribute("inert")).toBe(true);
  await act(async () => shop.key("‹Back")!.click());
  expect(onBuying).toHaveBeenLastCalledWith(false);
});

test("while a checkout opens, no other pack can be pressed", async () => {
  const onPack = vi.fn();
  const page = await open(READY, { left: 0, buying: true, onPack });
  await act(async () => page.key("30 coins")!.click());
  expect(onPack).toHaveBeenCalledWith(30);
  const opening = await open(READY, { left: 0, buying: true, onPack, checkout: { opening: 30 } });
  await act(async () => [opening.key("Opening checkout"), opening.key("100 coins")].forEach((key) => key!.click()));
  expect(onPack).toHaveBeenCalledTimes(1);
});

test("back from paying, the sprite starts by itself, once, and not when another photo was chosen meanwhile", async () => {
  const bought: State = { step: "ready", added: 30, starts: true };
  const page = await open(bought, { left: 30 });
  expect(page.onMake).not.toHaveBeenCalled(); // the visitor sees the photo and the new count first
  await act(() => vi.advanceTimersByTimeAsync(1000));
  await page.show({ step: "checking" });
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(page.onMake).toHaveBeenCalledTimes(1);

  const changed = await open(bought, { left: 30 });
  await changed.show(READY);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(changed.onMake).not.toHaveBeenCalled();
});

test("while a payment isn't confirmed, nothing can be made and the page says why", async () => {
  const page = await open({ step: "unconfirmed" }, { left: 0 });
  expect(page.strip()).toBe("Your coins aren't here yet.They show up once your payment is confirmed.");
  await act(async () => page.key("One moment...")!.click());
  expect(page.onMake).not.toHaveBeenCalled();
});
