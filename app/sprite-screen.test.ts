// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ComponentProps, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import sharp from "sharp";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { CANVASES, fakeSprite, type Shape } from "@/lib/fake-sprite";
import { LOOK } from "@/lib/look";
import { spriteSize } from "@/lib/sprite-size";
import { AccountView } from "./account/account-view";
import { dashes } from "./machine/chosen";
import { EXAMPLES } from "./machine/input";
import { SpriteView } from "./sprite/[run]/sprite-view";
import { SpriteScreen, type State } from "./sprite-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
// These two paint on a canvas, which the fake DOM doesn't have.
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
const EARLIER_DONE: State & { step: "done" } = { step: "done", run: "1", sprite: "data:,", scaled: "data:,", chosen: false, saved: false };

test.each([["the machine's key", READY], ["the button after an earlier one that failed", EARLIER_FAILED], ["the button beside an earlier sprite", EARLIER_DONE]])("after a failed drawing from %s what came back is counted on the key, with another photo too", async (_from, from) => {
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

/** The home page with a photo, one state after the other. */
async function open(first: State, more: Partial<ComponentProps<typeof SpriteScreen>> = {}) {
  const body = document.createElement("div");
  const root = createRoot(body);
  const onMake = vi.fn();
  const show = (state: State) =>
    act(async () => root.render(createElement(SpriteScreen, { pairs: [], state, photo: "blob:photo", usesCredit: false, left: 1, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake, ...more })));
  await show(first);
  return {
    show,
    onMake,
    key: (label: string) => [...body.querySelectorAll("button")].find((one) => one.textContent!.startsWith(label)),
    strip: () => body.querySelector('[role="alert"]')!.textContent,
    stage: () => body.querySelector("[data-machine]")!.getAttribute("data-stage"),
  };
}

test("of several photos, chosen or dropped, only the first goes any further", async () => {
  const body = document.createElement("div");
  const onPhoto = vi.fn();
  await act(async () => createRoot(body).render(createElement(SpriteScreen, { pairs: [], state: READY, usesCredit: false, left: 1, forSale: true, onPhoto, onNew: () => {}, onMake: () => {} })));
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
  expect(page.key("Change")).toBeUndefined();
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
  [{ step: "error", error: "unchecked" }, "That didn't workPlease try again.", "Make my sprite"],
  [{ step: "error", error: "photo-limit", wait: 20 }, "No more photos right nowTry again in 1 minute.", "Make my sprite"],
  [{ step: "error", error: "photo-limit", wait: 700 }, "No more photos right nowTry again in 12 minutes.", "Make my sprite"],
  [{ step: "error", error: "photo-limit", wait: 3600 }, "No more photos right nowTry again in 1 hour.", "Make my sprite"],
  [{ step: "error", error: "photo-limit", wait: 3700 }, "No more photos right nowTry again in 2 hours.", "Make my sprite"],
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
  const small = () => body.querySelector('a[download="sprite.png"]')!.textContent;
  // The outline of 1 and the shadow's 2 on every side, and ten pixels for each.
  const large = `${(width + 6) * 10} × ${(height + 6) * 10}`;
  const saved = () => body.querySelector('a[download="spritebooth.png"] small')!.textContent;

  await act(async () => root.render(createElement(SpriteView, { run: "1", sprite, until: "January 26, 2027", mine: true })));
  expect(saved()).toBe(large);

  const screen = (chosen: boolean) => createElement(SpriteScreen, { key: String(chosen), pairs: [], state: { ...EARLIER_DONE, sprite, chosen }, photo: "blob:photo", usesCredit: false, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} });
  await act(async () => root.render(screen(false)));
  expect(small()).toBe(`${width} x ${height}`);

  await act(async () => root.render(screen(true)));
  expect(saved()).toBe(large);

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

test.each<[Shape, string | undefined, string | undefined]>([
  ["person", undefined, undefined],
  ["wide", "under", "under"],
  ["square", "beside", "under"],
  ["tall", "beside", "under"],
  ["large-wide", "under", "under"],
  ["large-square", "beside", "under"],
  ["large-tall", "beside", "under"],
  ["large-upright", "beside", "under"],
])("the %s sprite's place by the photo is %s, and %s without a photo", async (shape, withPhoto, without) => {
  vi.stubGlobal("Image", class {}); // it never loads, because the fake DOM has no canvas to read it with
  const sprite = address((await fakeSprite(shape)).sprite);
  const body = document.createElement("div");
  const root = createRoot(body);
  const place = async (photo?: string) => {
    await act(async () => root.render(createElement(SpriteScreen, { pairs: [], state: { ...EARLIER_DONE, sprite, chosen: true }, photo, usesCredit: false, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} })));
    return body.querySelector<HTMLElement>("[data-screen]")!.dataset.place;
  };
  expect(await place("blob:photo")).toBe(withPhoto);
  expect(await place()).toBe(without);
});

test("after New photo, a group's photo moves back on the picture that stays", async () => {
  vi.stubGlobal("Image", class {}); // it never loads, because the fake DOM has no canvas to read it with
  const moved: Element[] = [];
  // The fake DOM lays nothing out and moves nothing, so the photo's frame gets a width from the machine it is on.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.closest("[data-place]") ? 300 : 147;
  });
  HTMLElement.prototype.animate = function () {
    moved.push(this);
    return { finished: new Promise(() => {}), finish: () => {}, cancel: () => {} } as unknown as Animation;
  };
  const sprite = address((await fakeSprite("wide")).sprite);
  const Page = () => {
    const [photo, setPhoto] = useState<string | undefined>("blob:photo");
    const state: State = photo ? { ...EARLIER_DONE, sprite, chosen: true } : READY;
    return createElement(SpriteScreen, { pairs: [], state, photo, usesCredit: false, forSale: true, onPhoto: () => {}, onNew: () => setPhoto(undefined), onMake: () => {} });
  };
  const body = document.body.appendChild(document.createElement("div"));
  onTestFinished(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
    body.remove();
  });
  await act(async () => createRoot(body).render(createElement(Page)));
  await act(async () => [...body.querySelectorAll("button")].find((one) => one.textContent!.includes("New photo"))!.click());
  await act(() => vi.advanceTimersByTimeAsync(LOOK.swap / 2));
  const photos = moved.filter((one) => one.matches("[data-photo]"));
  expect(photos).toHaveLength(1);
  expect(photos[0].isConnected).toBe(true);
});

test("a chosen photo has the line that the spot's dashes grow into, and an empty spot keeps its own", async () => {
  const body = document.createElement("div");
  const root = createRoot(body);
  const lines = async (photo?: string) => {
    await act(async () => root.render(createElement(SpriteScreen, { pairs: [], state: READY, photo, usesCredit: false, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} })));
    return body.querySelectorAll("rect[pathLength]");
  };
  expect(await lines()).toHaveLength(0);
  const [line] = await lines("blob:photo");
  expect(line).toBeDefined();
  expect((await lines("blob:another"))[0]).toBe(line); // the same one, so it doesn't start again
  expect(await lines()).toHaveLength(0);
});

test.each([[125.5, 246, 100], [94, 214.5, 82], [70.65, 176, 64]])("a spot of %d x %d has whole pairs of a dash and a gap", (width, height, count) => {
  expect(dashes(width, height)).toBe(count);
});

test("the examples on the machine have the size of their files", () => {
  for (const { name, width, height } of EXAMPLES) expect({ width, height }).toEqual(spriteSize(address(readFileSync(`public/examples/${name}/sprite.png`))));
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
  expect(shop.key("Change")).toBeUndefined();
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
  const page = await open(bought, { left: 30, usesCredit: true });
  expect(page.onMake).not.toHaveBeenCalled(); // the visitor sees the photo and the new count first
  await act(() => vi.advanceTimersByTimeAsync(1000));
  await page.show({ step: "checking" });
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(page.onMake).toHaveBeenCalledTimes(1);

  const changed = await open(bought, { left: 30, usesCredit: true });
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
