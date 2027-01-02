// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CANVASES, fakeSprite, type Shape } from "@/lib/fake-sprite";
import { LOOK } from "@/lib/look";
import { spriteSize } from "@/lib/sprite-size";
import { type Kept, SpritesBox } from "./machine/box";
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
  // The fake DOM's own rejects a promise that nobody has asked for when one is cancelled.
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, updatePlaybackRate: () => {}, finished: new Promise(() => {}) }), getAnimations: () => [] });
});
/** Closed after the test, or its timers go on without what is stubbed here. */
const roots: Root[] = [];
const rootIn = (body: HTMLElement) => roots[roots.push(createRoot(body)) - 1];
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const READY: State = { step: "ready" };
const DONE: State & { step: "done" } = { step: "done", run: "1", sprite: "data:,", scaled: "data:,", until: "January 26, 2027", saved: false };

test("after a failed drawing what came back is counted on the key, with another photo too", async () => {
  const body = document.createElement("div");
  const root = rootIn(body);
  const show = (more: Partial<ComponentProps<typeof SpriteScreen>>) =>
    act(async () => root.render(createElement(SpriteScreen, { state: READY, photo: "blob:photo", forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {}, ...more })));
  await show({ left: 1 });
  await act(async () => [...body.querySelectorAll("button")].find((one) => one.textContent!.startsWith("Make my sprite"))!.click());
  await show({ state: { step: "drawing" }, left: 0 });
  await show({ state: { step: "error", error: "failed" }, left: 0, cameBack: true });
  await act(() => vi.advanceTimersByTimeAsync(20_000)); // the machine is back at rest
  expect(body.textContent).toContain("Costs 1 coin");
  await show({ photo: "blob:another", left: 0, cameBack: true });
  expect(body.textContent).toContain("Costs 1 coin");
  await show({ photo: "blob:another", left: 0 }); // the page has been read again, and another tab has spent it
  expect(body.textContent).not.toContain("Costs 1 coin");
});

test("after a reload the wait has no way to buy or choose, and a failure leads back to the empty spot with the coin", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  const more = { photo: undefined, left: 0, onBuying: () => {} };
  const page = await open({ step: "drawing", run: "1" }, more);
  expect(page.stage()).toBe("waiting");
  expect(page.key("+Add your photo")!.hasAttribute("inert")).toBe(true);
  expect(page.text()).toContain("0 coins");
  expect(page.text()).not.toContain("Need coins?");

  await page.show({ step: "error", error: "failed" }, { left: 1 });
  expect(page.stage()).toBe("closing");
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(page.stage()).toBeNull();
  expect(page.strip()).toBe("Failed to render the sprite.Please try again.");
  expect(page.key("+Add your photo")!.hasAttribute("inert")).toBe(false);
  expect(page.key("Choose a photo")).toBeDefined();
  expect(page.text()).toContain("1 coin");
});

test("back from paying while another tab's sprite is made, the machine closes and the photo waits for the key", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  const page = await open({ step: "drawing", run: "1" }, { photo: undefined, left: 10 });
  expect(page.stage()).toBe("waiting");
  await page.show({ step: "ready", added: 10 }, { photo: "blob:photo" });
  expect(page.stage()).toBe("closing");
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(page.stage()).toBeNull();
  expect(page.onMake).not.toHaveBeenCalled();
  expect(page.key("Make my sprite")).toBeDefined();
});

/** The home page with a photo, one state after the other. */
async function open(first: State, more: Partial<ComponentProps<typeof SpriteScreen>> = {}) {
  const body = document.createElement("div");
  const root = rootIn(body);
  const onMake = vi.fn();
  const show = (state: State, now: typeof more = {}) =>
    act(async () => root.render(createElement(SpriteScreen, { state, photo: "blob:photo", left: 1, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake, ...more, ...now })));
  await show(first);
  return {
    body,
    show,
    drop: (file: File) => act(async () => void body.querySelector("main")!.dispatchEvent(Object.assign(new Event("drop", { bubbles: true }), { dataTransfer: { files: [file] } }))),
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
  await act(async () => rootIn(body).render(createElement(SpriteScreen, { state: READY, left: 1, forSale: true, onPhoto, onNew: () => {}, onMake: () => {} })));
  const files = ["first", "second", "third"].map((name) => new File([name], `${name}.jpg`, { type: "image/jpeg" }));

  const input = body.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(input.multiple).toBe(true);
  Object.defineProperty(input, "files", { value: files });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  expect(onPhoto.mock.calls).toEqual([[files[0]]]);

  await act(async () => body.querySelector("main")!.dispatchEvent(Object.assign(new Event("drop", { bubbles: true }), { dataTransfer: { files } })));
  expect(onPhoto.mock.calls).toEqual([[files[0]], [files[0]]]);
});

test("a photo dropped on a finished sprite waits until the machine has gone back to the last one, and only the first counts", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  const [onPhoto, onNew] = [vi.fn(), vi.fn()];
  const page = await open(DONE, { onPhoto, onNew });
  const [file, late] = ["next", "late"].map((name) => new File([name], `${name}.jpg`, { type: "image/jpeg" }));
  await page.drop(file);
  expect([page.stage(), onPhoto.mock.calls]).toEqual(["unturn", []]);
  await page.drop(late);
  await act(() => vi.advanceTimersByTimeAsync(LOOK.swap / 2));
  expect([page.stage(), onNew.mock.calls.length, onPhoto.mock.calls]).toEqual(["unarrive", 1, []]);
  await act(() => vi.advanceTimersByTimeAsync(LOOK.swap));
  expect([page.stage(), onPhoto.mock.calls]).toEqual([null, [[file]]]);
});

test("a photo dropped as the sprite comes waits until that is there and has gone again", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  const [onPhoto, onDropped, onLeave, onNew] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const page = await open({ step: "drawing", run: "1" }, { onPhoto, onDropped, onLeave, onNew });
  await page.show(DONE);
  await vi.waitFor(() => expect(page.stage()).toBe("arrive"));
  const file = new File(["next"], "next.jpg", { type: "image/jpeg" });
  await page.drop(file);
  expect([page.stage(), onDropped.mock.calls, onPhoto.mock.calls]).toEqual(["arrive", [[file]], []]);
  expect(onLeave).toHaveBeenCalledOnce(); // at the drop, so that the address of a link pressed after it wins
  for (let i = 0; i < 9 && page.stage(); i++) await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(onLeave).toHaveBeenCalledOnce();
  expect([onNew.mock.calls.length, onPhoto.mock.calls]).toEqual([1, [[file]]]);
});

test("a photo dropped while the machine closes after a failure is there once it has closed", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  const onPhoto = vi.fn();
  const page = await open({ step: "drawing", run: "1" }, { onPhoto });
  await page.show({ step: "error", error: "failed" });
  expect(page.stage()).toBe("closing");
  const file = new File(["next"], "next.jpg", { type: "image/jpeg" });
  await page.drop(file);
  expect(onPhoto).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect([page.stage(), onPhoto.mock.calls]).toEqual([null, [[file]]]);
});

test("New photo hands on no photo, also after one was dropped before", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  const onPhoto = vi.fn();
  const page = await open(DONE, { onPhoto });
  await page.drop(new File(["next"], "next.jpg", { type: "image/jpeg" }));
  await act(() => vi.advanceTimersByTimeAsync(2000));
  await act(async () => page.key("‹New photo")!.click());
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(onPhoto).toHaveBeenCalledTimes(1);
});

test("the key for a new photo shrinks away from who signs out, and never was there for anybody else", async () => {
  const page = await open(DONE);
  await page.show(DONE, { theirs: true });
  expect(page.body.querySelector("[data-pill]")?.matches("[data-gone][inert]")).toBe(true);
  const other = await open(DONE, { theirs: true });
  expect(other.body.querySelector("[data-pill]")).toBeNull();
});

test("there is no pill from the press until the machine is back or the sprite is there, and then it works", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  const page = await open(READY);
  const pill = () => page.body.querySelector<HTMLElement>("[data-pill]")!;
  const shows = () => !pill().matches("[data-gone]") && !pill().inert && pill().textContent;
  const picks = vi.spyOn(page.body.querySelector<HTMLInputElement>("input[type=file]")!, "click").mockImplementation(() => {});
  expect(shows()).toBe("Change photo");
  await page.show({ step: "checking" });
  expect(shows()).toBe(false);
  await page.show({ step: "warned", warning: "unclear" });
  expect(shows()).toBe("Change photo");
  await page.show({ step: "checking" });
  await page.show({ step: "drawing", run: "1" });
  expect([page.stage(), shows()]).toEqual(["asked", false]);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect([page.stage(), shows()]).toEqual(["waiting", false]);
  await page.show({ step: "error", error: "failed" });
  expect([page.stage(), shows()]).toEqual(["closing", false]);
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect([page.stage(), shows()]).toEqual([null, "Change photo"]);
  await act(async () => pill().click());
  expect(picks).toHaveBeenCalledOnce();
  await page.show({ step: "checking" });
  await page.show({ step: "error", error: "refused" });
  expect(shows()).toBe("Change photo");
});

test("another photo grows over the one before, which stays under it until then", async () => {
  const page = await open(READY);
  await page.show(READY, { photo: "blob:another" });
  const photos = () => [...page.body.querySelectorAll("[data-enters] [data-photo] img")].map((one) => one.getAttribute("src"));
  expect(photos()).toEqual(["blob:photo", "blob:another"]);
  await act(async () => page.body.querySelector("[data-enters]")!.dispatchEvent(new Event("animationend", { bubbles: true })));
  expect(photos()).toEqual(["blob:another"]);
});

test("with reduced motion another photo takes the place of the one before at once", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener: () => {}, removeEventListener: () => {} }));
  const page = await open(READY);
  await page.show(READY, { photo: "blob:another" });
  expect([...page.body.querySelectorAll("[data-enters] [data-photo] img")].map((one) => one.getAttribute("src"))).toEqual(["blob:another"]);
});

test("the box closes as a drawing starts, turns round when the drawing fails meanwhile, and is not moved with reduced motion", async () => {
  for (const still of [false, true]) {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: still && query.includes("reduce"), addEventListener: () => {}, removeEventListener: () => {} }));
    const moved: { part: Element; reverse: ReturnType<typeof vi.fn> }[] = [];
    Object.assign(HTMLElement.prototype, {
      animate(this: Element) {
        const reverse = vi.fn();
        moved.push({ part: this, reverse });
        return { cancel: () => {}, finish: () => {}, finished: new Promise(() => {}), reverse, effect: {} };
      },
      getAnimations: () => [],
    });
    const sprites: Kept[] = [{ run: "2", minutes: 0 }];
    const page = await open(READY, { sprites });
    const box = () => moved.filter(({ part }) => part.closest("section"));
    await act(async () => page.key("Make my sprite")!.click());
    await page.show({ step: "checking" }, { sprites });
    await page.show({ step: "drawing" }, { sprites });
    expect([page.stage(), box().length]).toEqual(["asked", 0]);
    await act(() => vi.advanceTimersByTimeAsync(LOOK.coinAt));
    await act(() => vi.advanceTimersByTimeAsync(LOOK.signAt));
    expect([page.stage(), box().length > 0]).toEqual(["blank", !still]);
    const closing = box();
    await page.show({ step: "error", error: "failed" }, { sprites });
    await act(() => vi.advanceTimersByTimeAsync(LOOK.growAt - LOOK.signAt));
    expect(page.stage()).toBe("back");
    await act(() => vi.advanceTimersByTimeAsync(LOOK.swap / 2));
    expect(page.stage()).toBeNull();
    expect(box()).toHaveLength(closing.length); // no second set over the first
    for (const { reverse } of closing) expect(reverse).toHaveBeenCalledOnce();
  }
});

/** The home page right after the press, with the photo still looked at. `count` is what the slot says. */
async function press(left = 3) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener: () => {}, removeEventListener: () => {} })); // the coin takes no time
  vi.stubGlobal("requestAnimationFrame", (then: FrameRequestCallback) => setTimeout(() => then(performance.now())));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, finished: Promise.resolve() }), getAnimations: () => [] });
  const page = await open(READY, { left, onBuying: () => {} });
  await act(async () => page.key("Make my sprite")!.click());
  await page.show({ step: "checking" });
  return { ...page, count: () => [...page.body.querySelectorAll("[data-machine] span")].map((one) => one.textContent!.match(/^(\d+) coins?$/)?.[1]).find(Boolean), wait: (time: number) => act(() => vi.advanceTimersByTimeAsync(time)) };
}
const REFUSED: State = { step: "error", error: "refused" };
const WARNED: State = { step: "warned", warning: "unclear" };

test("the key answers the press at once, and the coin goes in at its time, whether or not the photo is still looked at", async () => {
  for (const next of [undefined, { step: "drawing" }] as const) {
    const page = await press();
    const key = page.key("One moment...")!;
    expect(key.getAttribute("aria-disabled")).toBe("true");
    await act(async () => key.click());
    expect(page.onMake).toHaveBeenCalledTimes(1);
    if (next) await page.show(next);
    await page.wait(LOOK.coinAt - 1);
    expect(page.stage()).toBe("asked");
    await page.wait(1);
    expect(page.stage()).toBe("pressed");
  }
});

test("a photo that is turned down before the coin moves leaves it there, and says so at once", async () => {
  for (const state of [REFUSED, WARNED]) {
    const page = await press();
    await page.wait(LOOK.coinAt / 2);
    await page.show(state);
    expect([page.stage(), page.count()]).toEqual([null, "3"]);
    expect(page.strip()).not.toBe("");
  }
});

test("the count goes down once a drawing has started, and not for a photo that is turned down, however late", async () => {
  for (const at of [LOOK.coinAt + LOOK.signAt + 50, 5000])
    for (const state of [REFUSED, WARNED]) {
      const page = await press();
      await page.wait(at);
      expect(page.count()).toBe("3");
      await page.show(state);
      expect(page.count()).toBe("3");
      await page.wait(3000);
      expect([page.stage(), page.count()]).toEqual([null, "3"]);
    }
  const page = await press();
  await page.wait(5000);
  await page.show({ step: "drawing", unsure: true }); // the answer got lost
  await page.wait(100);
  expect(page.count()).toBe("3");
  await page.show({ step: "error", error: "failed" });
  await page.wait(3000);
  expect(page.count()).toBe("3");

  await act(async () => page.key("Make my sprite")!.click());
  await page.show({ step: "checking" });
  await page.wait(5000);
  await page.show({ step: "drawing" });
  await page.wait(100);
  expect(page.count()).toBe("2");
});

test("after a warning that came while the machine grew, the next press goes the whole way again", async () => {
  const page = await press();
  await page.wait(5000);
  await page.show(WARNED);
  await page.wait(3000);
  await act(async () => page.key("Continue anyway")!.click());
  await page.show({ step: "checking" });
  expect([page.stage(), page.count()]).toEqual(["asked", "3"]);
  await page.show({ step: "drawing" });
  await page.wait(5000);
  expect([page.stage(), page.count()]).toEqual(["waiting", "2"]);
});

test("a screen reader hears of a drawing only once there is one", async () => {
  const page = await press();
  const news = () => page.body.querySelector("main > [aria-live]")!.textContent;
  expect(news()).toBe("One moment...");
  await page.wait(5000);
  expect(news()).toBe("One moment...");
  await page.show(REFUSED);
  expect(news()).toBe("");
  const other = await press();
  await other.show({ step: "drawing" });
  expect(other.body.querySelector("main > [aria-live]")!.textContent).toBe("Drawing your sprite. This takes 20 to 30 seconds.");
});

test("the packs come out once the machine is back, when the free sprite turns out to be used", async () => {
  const page = await press(1);
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null); // the chest would paint
  await page.wait(5000);
  await page.show(READY, { left: 0, buying: true });
  expect([page.stage(), page.key("30 coins")]).toEqual(["closing", undefined]);
  await page.wait(3000);
  expect([page.stage(), !!page.key("30 coins")]).toEqual([null, true]);
});

test("a saved sprite goes through the machine too, and takes nothing", async () => {
  const page = await press();
  await page.show({ step: "done", run: "1", sprite: "data:,", scaled: "data:,", until: "January 26, 2027", saved: true });
  expect(page.stage()).toBe("asked");
  await page.wait(LOOK.coinAt + LOOK.signAt + 50);
  expect([page.stage(), page.count()]).toEqual(["blank", "3"]);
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
  expect(page.key("Change")!.hasAttribute("inert")).toBe(false);
  const goOn = page.key("Continue anyway")!;
  expect(goOn.textContent).toContain("Costs 1 coin");
  await act(async () => goOn.click());
  expect(page.onMake).toHaveBeenCalledTimes(1);
});

test.each<[State, string, string]>([
  [{ step: "error", error: "refused" }, "We couldn't use that photoTry a clear photo of one adult.", "Choose a photo"],
  [{ step: "error", error: "unchecked" }, "Failed to render the sprite.Please try again.", "Make my sprite"],
  [{ step: "error", error: "free-used" }, "The free sprite is used up.", "Make my sprite"],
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
  const root = rootIn(body);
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
    }, 10_000); // it takes longer than a second on a busy computer
  };

  await act(async () => root.render(createElement(SpriteView, { run: "1", sprite, until: "January 26, 2027", mine: true })));
  await isSaved(large);

  const screen = createElement(SpriteScreen, { state: { ...DONE, sprite }, photo: "blob:photo", forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} });
  await act(async () => root.render(screen));
  await isSaved(large);

  await act(async () => root.render(createElement(SpritesBox, { sprites: [{ run: "1", sprite, minutes: 0 }] })));
  expect(style("li a > span")).toEqual([String(width), String(height)]);
});

test("a member's coins are in the header of a sprite's own page, which has no slot to show them", () => {
  vi.stubGlobal("Image", class {}); // it never loads, because the fake DOM has no canvas to read it with
  const body = document.createElement("div");
  const account = { email: "ada@example.com", credits: 7, canBuy: true };
  act(() => rootIn(body).render(createElement(SpriteView, { run: "1", sprite: "data:,", until: "January 26, 2027", mine: true, account })));
  expect(body.querySelector("header button")!.textContent).toBe("7 coins");
});

test("a chosen photo has the line that the spot's dashes grow into, and an empty spot keeps its own", async () => {
  const body = document.createElement("div");
  const root = rootIn(body);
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
    await act(async () => rootIn(body).render(createElement(SpriteScreen, { state: { step: "drawing" }, photo: "blob:photo", left, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} })));
    const slot = body.querySelector("[data-machine] canvas[width]")!.parentElement!;
    expect(slot.querySelectorAll("svg")).toHaveLength(missing);
    expect([...slot.querySelectorAll("canvas")].at(-1)!.hidden).toBe(!coin);
  }
});

test("with nothing left the make key opens the pack keys and sends nothing, and Back returns to it", async () => {
  Object.assign(HTMLElement.prototype, { animate: () => ({ cancel: () => {}, finish: () => {}, finished: Promise.resolve() }) });
  const onBuying = vi.fn();
  const page = await open(READY, { left: 0, onBuying });
  await act(async () => page.key("Make my sprite")!.click());
  expect(onBuying).toHaveBeenLastCalledWith(true, "make key");
  expect(page.onMake).not.toHaveBeenCalled();

  const shop = await open(READY, { left: 0, onBuying, buying: true });
  expect(shop.key("Make my sprite")).toBeUndefined();
  expect(shop.key("Change")).toBeUndefined(); // the pill says Back now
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

test("back from paying, nothing is made until the key is pressed, and without a photo the key asks for one", async () => {
  const page = await open({ step: "ready", added: 30 }, { left: 30 });
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(page.onMake).not.toHaveBeenCalled();
  await act(async () => page.key("Make my sprite")!.click());
  expect(page.onMake).toHaveBeenCalledOnce();
  await page.show({ step: "ready", added: 30 }, { left: 30, photo: undefined });
  expect(page.key("Choose a photo")).toBeDefined();
});

test("while a payment isn't confirmed, nothing can be made and the page says why", async () => {
  const page = await open({ step: "unconfirmed" }, { left: 0 });
  expect(page.strip()).toBe("Your coins aren't here yet.They show up once your payment is confirmed.");
  await act(async () => page.key("One moment...")!.click());
  expect(page.onMake).not.toHaveBeenCalled();
});
