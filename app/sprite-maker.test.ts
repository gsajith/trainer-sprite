// @vitest-environment happy-dom
import { act, type ComponentProps, createElement, startTransition, use, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { shrink } from "@/lib/shrink";
import type { SpriteError, SpriteReply } from "@/lib/sprite-api";
import type { Account } from "./account";
import { forgetBuyer, startWait } from "./checkout-notes";
import { ask, SpriteMaker } from "./sprite-maker";
import { SpriteScreen, type State } from "./sprite-screen";

vi.mock("@/lib/shrink", async (original) => ({ ...(await original<object>()), shrink: vi.fn(async (file: Blob): Promise<unknown> => file) }));
vi.mock("./sprite-screen", () => ({ SpriteScreen: vi.fn(() => null) }));
/** Each time the page is read again, which lasts until `refreshed`. */
const refreshes: (() => void)[] = [];
const router = { refresh: () => new Promise<void>((resolve) => refreshes.push(resolve)), replace: vi.fn() };
const refreshed = async () => refreshes.splice(0).forEach((end) => end());
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => location.pathname }));
const buyPack = vi.fn(async (): Promise<string | null> => "https://checkout.stripe.com/c/1");
vi.mock("./actions", () => ({ buyPack: (...asked: []) => buyPack(...asked) }));

const photo = new File(["a photo"], "me.jpg", { type: "image/jpeg" });
/** What the server says when it is asked how the drawing goes. */
let outcome: (run: string) => SpriteReply;
const started = (run: string): SpriteReply => ({ run, state: "running" });
/** What it says to a start. */
let answer = started;
const fetch = vi.fn(async (url: string, init?: RequestInit) => {
  const sent = new Headers(init?.headers).get("x-run");
  const reply: SpriteReply = sent ? answer(sent) : outcome(url.split("run=")[1]);
  return { status: 200, json: async () => reply };
});
/** How often the page sent a photo so far. */
const starts = () => fetch.mock.calls.filter(([url, init]) => url === "/api/sprite" && init?.method === "POST").length;
/** What the page told the server about the stages of buying, in order. */
const reports = () => fetch.mock.calls.flatMap(([url, init]) => (url === "/api/credits/stage" ? [JSON.parse(String(init!.body)) as Record<string, unknown>] : []));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetch);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  fetch.mockClear();
  router.replace.mockClear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  answer = started;
});
/** The pages on screen. One that stays hears what the next test does to the window. */
const pages: Root[] = [];
afterEach(async () => {
  await act(async () => pages.splice(0).forEach((root) => root.unmount()));
  await forget();
  await act(refreshed); // React counts a transition that never ends in the next test too
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("where the person is stays with the photo, also when it is chosen again after a reload", async () => {
  const person = { top: 0.5, bottom: 0.9, left: 0.2, right: 0.4 };
  answer = (run) => ({ run, state: "running", person });
  outcome = (run) => ({ run, state: "done", sprite: "data:,", scaled: "data:,", until: "January 26, 2027" });
  const page = await open({ left: 1 });
  await page.press();
  await page.hear();
  expect(page.screen().state).toMatchObject({ step: "done", person });
  // Only this browser's storage is left. The saved sprite comes without a check.
  answer = () => ({ run: "saved", state: "done", sprite: "data:,", scaled: "data:,", until: "January 26, 2027" });
  expect(await ask(photo)).toMatchObject({ step: "done", saved: true, person });
  const other = await ask(new File(["another photo"], "you.jpg", { type: "image/jpeg" }));
  expect(other).toMatchObject({ step: "done", person: undefined });
});

type Home = Pick<ComponentProps<typeof SpriteMaker>, "left" | "sprites">;
/** The home page in a browser, with a photo chosen. */
async function open(home: Home) {
  const root = createRoot(document.createElement("div"));
  pages.push(root);
  const show = (now: Home) => act(async () => root.render(createElement(SpriteMaker, { forSale: true, ...now })));
  const screen = () => vi.mocked(SpriteScreen).mock.lastCall![0];
  await show(home);
  const choose = () => act(async () => screen().onPhoto!(photo));
  await choose();
  return {
    screen,
    choose,
    press: () => act(async () => screen().onMake()),
    /** The page has been read again. */
    refresh: async (now: Home) => {
      await show(now);
      await act(refreshed);
    },
    /** The page asks how the drawing went. */
    hear: () => act(() => vi.advanceTimersByTimeAsync(2000)),
  };
}

test.each([false, true])("what a failed drawing gave back counts again at once, also after a second failure and with another photo: %s", async (another) => {
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  const page = await open({ left: 1 });
  for (let i = 0; i < 2; i++) {
    await page.press();
    await page.refresh({ left: 0 });
    await page.hear();
    expect(page.screen()).toMatchObject({ cameBack: true, state: { step: "error", error: "failed" } });
    if (another) await page.choose();
  }
});

test("a refused start gave nothing back", async () => {
  answer = () => ({ error: "too-many" });
  const page = await open({ left: 0 });
  await page.press();
  expect(page.screen()).toMatchObject({ cameBack: false, state: { step: "error" } });
});

test.each<[string, (run: string) => SpriteReply]>([
  ["a server error", () => ({ error: "failed" })],
  ["a saved sprite", () => ({ run: "saved", state: "done", sprite: "data:,", scaled: "data:,", until: "January 26, 2027" })],
])("a start that took nothing leaves what came back before it: %s", async (_name, nothing) => {
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  const page = await open({ left: 1 });
  await page.press();
  await page.refresh({ left: 0 });
  await page.hear();
  answer = nothing;
  await page.press();
  expect(page.screen().cameBack).toBe(true);
});

test.each<SpriteError>(["free-used", "too-many"])("a start that is refused after a failure forgets what came back before it: %s", async (error) => {
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  const page = await open({ left: 1 });
  await page.press();
  await page.hear();
  expect(page.screen().cameBack).toBe(true);
  answer = () => ({ error });
  await page.press();
  await page.refresh({ left: 1 });
  expect(page.screen()).toMatchObject({ cameBack: false, state: { step: "error", error } });
});

test("once the page is read again, what it says counts, not what came back", async () => {
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  const page = await open({ left: 1 });
  await page.press();
  await page.refresh({ left: 0 });
  await page.hear();
  await page.refresh({ left: 0 }); // another tab has spent it
  expect(page.screen()).toMatchObject({ cameBack: false, state: { step: "error" } });
  answer = () => ({ error: "failed" });
  await page.press();
  expect(page.screen().cameBack).toBe(false); // nor does it count again while the page is read once more
});

/** What the starts so far sent in one header. */
const sent = (name: string) => fetch.mock.calls.flatMap(([, init]) => (init?.method === "POST" ? [new Headers(init.headers).get(name)] : []));

test("a warning waits for the visitor, who goes on with the same photo, also after a drawing that failed", async () => {
  answer = () => ({ warning: "unclear", checked: "the answer" });
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  const page = await open({ left: 1 });
  await page.press();
  expect(page.screen().state).toEqual({ step: "warned", warning: "unclear" });
  answer = started;
  await page.press();
  expect(page.screen().state).toMatchObject({ step: "drawing" });
  await page.hear();
  await page.press();
  expect(sent("x-anyway")).toEqual([null, "1", "1"]);
  await page.hear();
  await page.choose();
  await page.press();
  expect(sent("x-anyway").at(-1)).toBeNull(); // the visitor hasn't seen a warning about this one
});

test("the answer of a photo's check goes along with the same photo, and with no other", async () => {
  answer = () => ({ error: "refused", checked: "the answer" });
  const other = new File(["another photo"], "me.jpg", { type: "image/jpeg" });
  const same = new File(["a photo"], "copy.jpg", { type: "image/jpeg" });
  for (const file of [photo, other, same]) await ask(file);
  expect(sent("x-checked")).toEqual([null, null, "the answer"]);
});

test("while the photo is looked at the page says so, and only then draws", async () => {
  let reply = () => {};
  fetch.mockImplementationOnce(async (_url, init) => {
    await new Promise<void>((resolve) => (reply = resolve));
    return { status: 202, json: async () => started(new Headers(init?.headers).get("x-run")!) };
  });
  const page = await open({ left: 1 });
  let pressed: unknown;
  await act(async () => {
    pressed = page.screen().onMake();
  });
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(page.screen().state).toEqual({ step: "checking" });
  await act(async () => {
    reply();
    await pressed;
  });
  expect(page.screen().state).toMatchObject({ step: "drawing" });
});

test("after a lost answer the page asks for longer than the check of a photo can take", async () => {
  const page = await open({ left: 1 });
  fetch.mockRejectedValueOnce(new TypeError("the connection is gone"));
  await page.press();
  const unknown = async () => {
    fetch.mockResolvedValueOnce({ status: 404, json: async () => ({ error: "failed" }) });
    await page.hear();
  };
  for (let seconds = 2; seconds <= 22; seconds += 2) await unknown(); // the check can take 20
  expect(page.screen().state.step).toBe("drawing");
  await unknown();
  expect(page.screen().state).toMatchObject({ step: "error", error: "failed" });
});

test("a limit says how long it lasts", async () => {
  answer = () => ({ error: "photo-limit", wait: 700 });
  expect(await ask(photo)).toEqual({ step: "error", error: "photo-limit", wait: 700 });
});

test.each(["not-a-photo", "refused"] as const)("a file the browser finds %s isn't sent", async (problem) => {
  vi.mocked(shrink).mockResolvedValueOnce(problem);
  expect(await ask(photo)).toEqual({ step: "error", error: problem });
  expect(fetch).not.toHaveBeenCalled();
});

/** Waits in real time, because reading a photo takes some. */
async function until(done: () => boolean) {
  for (const end = performance.now() + 5000; !done(); ) {
    if (performance.now() > end) throw new Error("it never came");
    await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
  }
}

/** The page of a visitor without a coin, who presses a pack key. Gives where the browser went. */
async function pays(more: object = {}, chooses = true) {
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  const { root, show, screen } = await arrive({ left: 0, credits: 0, account: "guest", ...more });
  if (chooses) await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onBuying!(true));
  await act(async () => screen().onPack!(30));
  await until(() => !screen().checkout!.opening || assign.mock.calls.length > 0);
  const gone = assign.mock.lastCall?.[0];
  assign.mockRestore();
  return { gone, show, screen, leave: () => act(async () => root.unmount()) };
}
type Arrival = Home & { credits?: number; account?: Account };
/** The home page as it loads. */
async function arrive(home: Arrival) {
  const root = createRoot(document.createElement("div"));
  pages.push(root);
  const show = (now: Arrival) => act(async () => root.render(createElement(SpriteMaker, { forSale: true, ...now })));
  await show(home);
  return { root, show, screen: () => vi.mocked(SpriteScreen).mock.lastCall![0] };
}
/** The checkout is another site, so what the page had in memory is gone. Here somebody else's page makes it forget the photo. */
async function forget() {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(SpriteMaker, { forSale: true, left: 1, credits: 0, account: { email: "nobody@example.com", credits: 0, canBuy: true } })));
  await act(async () => root.unmount());
}
/** Comes to an address. A payment that isn't confirmed yet leads back with the attempt that the tab left with. */
const at = (address: string) => {
  const left = sessionStorage.getItem("attempt-left") ?? sessionStorage.getItem("attempt-coins-page");
  history.replaceState(null, "", address === "/?coins=wait" && left ? `${address}&attempt=${left}` : address);
};

test("a pack key goes to Stripe's page for that pack, and the photo stays in this browser", async () => {
  buyPack.mockClear();
  const { gone } = await pays();
  expect(buyPack).toHaveBeenCalledWith("/", true, 30, expect.any(Object));
  expect(gone).toBe("https://checkout.stripe.com/c/1");
  expect(sessionStorage.getItem("photo")).toBe(`guest data:image/jpeg;base64,${btoa("a photo")}`);
  expect(fetch.mock.calls.filter(([url]) => url !== "/api/credits/stage")).toEqual([]); // nothing of it went to our server
});

test("a checkout that doesn't open says so and keeps nothing", async () => {
  buyPack.mockResolvedValueOnce(null);
  const { gone, screen } = await pays();
  expect(gone).toBeUndefined();
  expect(screen()).toMatchObject({ buying: true, checkout: { failed: true } });
  expect(sessionStorage.length).toBe(0);
});

test("a photo that fills the browser's storage doesn't stop the checkout", async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    removeItem: (key: string) => kept.delete(key),
    setItem: (key: string, value: string) => {
      if (kept.has("photo")) throw new Error("full");
      kept.set(key, value);
    },
  });
  const { gone } = await pays();
  vi.unstubAllGlobals();
  expect(gone).toBe("https://checkout.stripe.com/c/1");
  expect([...kept.keys()]).toEqual(["credits-before", "from-pack-keys", "attempt-left", "photo"]);
});

test("nobody pays for a photo that can't be sent", async () => {
  buyPack.mockClear();
  vi.mocked(shrink).mockResolvedValueOnce("refused");
  const { screen } = await arrive({ left: 0, credits: 0 });
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onPack!(30));
  expect(screen()).toMatchObject({ buying: false, state: { step: "error", error: "refused" } });
  expect(buyPack).not.toHaveBeenCalled();
});

test("back from paying, the photo is there again, a press makes the sprite, and the browser keeps nothing", async () => {
  await (await pays()).leave();
  at("/?coins=added");
  const { screen } = await arrive({ left: 30, credits: 30 });
  expect(screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), buying: false, state: { step: "ready", added: 30 } });
  expect(location.search).toBe("");
  expect(sessionStorage.length).toBe(0);
  expect(starts()).toBe(0);
  await act(async () => screen().onMake());
  expect(starts()).toBe(1);
});

test("back from a cancelled checkout, the pack keys are there again with the photo", async () => {
  await (await pays()).leave();
  const { screen } = await arrive({ left: 0, credits: 0 });
  expect(screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), buying: true, state: { step: "ready" } });
  expect(sessionStorage.length).toBe(0);
});

test("coins that came some other way are counted when the checkout was cancelled", async () => {
  await (await pays()).leave();
  const { screen } = await arrive({ left: 12, credits: 12 });
  expect(screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), state: { step: "ready", added: 12 } });
});

test.each([["/", "guest"], ["/?coins=added", "guest"], ["/?coins=wait", "guest"], ["/?coins=added", "ada@example.com"]])("back at %s, somebody other than the buyer (%s) sees no photo", async (address, buyer) => {
  const as = (email: string) => (email === "guest" ? "guest" : { email, credits: 0, canBuy: true }) as Arrival["account"];
  await (await pays({ account: as(buyer) })).leave();
  at(address);
  const { screen } = await arrive({ left: 12, credits: 12, account: as("bob@example.com") });
  expect(screen()).toMatchObject({ photo: undefined, buying: false, state: { step: "ready" } });
  expect(sessionStorage.length).toBe(0);
  expect(location.search).toBe("");
});

test.each([0, 12])("somebody with %i coins who signs in while a payment is waited for doesn't get the photo", async (credits) => {
  await (await pays()).leave();
  at("/?coins=wait");
  const { screen, show } = await arrive({ left: 0, credits: 0, account: "guest" });
  expect(screen().state).toEqual({ step: "unconfirmed" });
  await show({ left: credits, credits, account: { email: "bob@example.com", credits, canBuy: true } });
  expect(screen()).toMatchObject({ photo: undefined, state: { step: "ready" } });
});

test("a payment that isn't confirmed yet is waited for, and then the photo is still there", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  await (await pays()).leave();
  at("/?coins=wait");
  const { screen, show } = await arrive({ left: 0, credits: 0 });
  expect(screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), buying: false, state: { step: "unconfirmed" } });
  expect(sessionStorage.getItem("photo")).toBeNull();
  const before = refreshes.length;
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(refreshes.length).toBe(before + 1);
  await show({ left: 30, credits: 30 });
  expect(screen().state).toEqual({ step: "ready", added: 30 });
  expect(location.search).toBe("");
});

test.each([["another photo", photo, 1], ["no photo", new File(["words"], "a.txt", { type: "text/plain" }), 0]])("with %s chosen during the wait, the coins come after ten minutes and nothing is made without a press", async (_, file, photos) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await (await pays()).leave();
  at("/?coins=wait");
  const { screen, show } = await arrive(NO_COINS);
  const paidWith = screen().photo;
  await act(async () => screen().onPhoto!(file));
  const chosen = screen().photo;
  expect(chosen).not.toBe(paidWith);
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
  const before = refreshes.length;
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(refreshes.length).toBe(before + 1);
  await show({ ...NO_COINS, left: 30, credits: 30 });
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(refreshes.length).toBe(before + 1); // it is over
  expect(screen()).toMatchObject({ photo: chosen, state: { step: "ready", added: 30 } });
  expect(starts()).toBe(0);
  await act(async () => screen().onMake());
  expect(starts()).toBe(photos);
  expect(sentAlong()).toEqual(Array(photos).fill(null)); // it isn't the photo that was paid for
});

test.each(["guest", "ada@example.com"])("a pack that %s paid for on the page of packs is waited for here, with no photo from before", async (by) => {
  const account = by === "guest" ? by : { email: by, credits: 0, canBuy: true as const };
  await (await pays({ account })).leave(); // from the pack keys, and nobody came back
  await forget();
  sessionStorage.setItem("left-coins-page", JSON.stringify({ by, had: 0 }));
  sessionStorage.setItem("attempt-coins-page", "packs-1");
  sessionStorage.removeItem("attempt-left");
  at("/?coins=wait");
  const { screen, show } = await arrive({ ...NO_COINS, account });
  expect(screen()).toMatchObject({ photo: undefined, buying: false, state: { step: "unconfirmed" } });
  await act(async () => screen().onPhoto!(photo));
  expect(screen()).toMatchObject({ photo: expect.any(String), state: { step: "unconfirmed" } });
  await show({ left: 30, credits: 30, account });
  expect(screen()).toMatchObject({ photo: expect.any(String), state: { step: "ready", added: 30 } });
  expect(location.search).toBe("");
  await act(async () => screen().onMake());
  expect(sentAlong()).toEqual([null]);
});

test("a wait for the pack keys' own payment keeps its photo, whatever the page of packs left before", async () => {
  sessionStorage.setItem("left-coins-page", JSON.stringify({ by: "guest", had: 0 }));
  await (await pays()).leave();
  at("/?coins=wait");
  expect((await arrive(NO_COINS)).screen()).toMatchObject({ photo: expect.any(String), state: { step: "unconfirmed" } });
});

test("a reload while a payment is waited for goes on waiting, and makes nothing once the coins are there", async () => {
  await (await pays()).leave();
  at("/?coins=wait");
  await (await arrive(NO_COINS)).root.unmount();
  const { screen, show } = await arrive(NO_COINS);
  expect(screen().state).toEqual({ step: "unconfirmed" });
  await act(async () => screen().onPhoto!(photo)); // the first one is gone
  await show({ ...NO_COINS, left: 30, credits: 30 });
  expect(screen().state).toEqual({ step: "ready", added: 30 });
  expect(starts()).toBe(0);
  await act(async () => screen().onMake());
  expect(sentAlong()).toEqual([null]);
});

test("a photo that stays through the wait still counts for its purchase", async () => {
  await (await pays()).leave();
  const { attempt } = reports()[0];
  at("/?coins=wait");
  const { screen, show } = await arrive(NO_COINS);
  await show({ ...NO_COINS, left: 30, credits: 30 });
  await act(async () => screen().onMake());
  expect(sentAlong()).toEqual([attempt]);
});

test("a sprite that got done during the wait stays when the coins come", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await (await pays({}, false)).leave();
  at("/?coins=wait");
  outcome = (run) => ({ run, state: "done", sprite: "data:,", scaled: "data:,", until: "January 26, 2027" });
  const { screen, show } = await arrive(NO_COINS);
  answer = () => ({ run: "another tab's", state: "running" });
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onMake());
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(screen().state).toMatchObject({ step: "done" });
  const before = refreshes.length;
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(refreshes.length).toBe(before); // the sprite has its own address, and the way home reads the page again
  await show({ ...NO_COINS, left: 30, credits: 30 });
  expect(screen()).toMatchObject({ left: 30, state: { step: "done", run: "another tab's" } });
});

test("a finished sprite at its own address isn't swapped for its page while a payment is waited for", async () => {
  await (await pays()).leave();
  at("/?coins=wait");
  answer = (run) => ({ run, state: "done", sprite: "data:,", scaled: "data:,", until: "January 26, 2027" });
  const { screen } = await arrive(NO_COINS);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await act(async () => screen().onMake());
  expect(location.pathname).toMatch(/^\/sprite\//);
  const before = refreshes.length;
  await act(() => vi.advanceTimersByTimeAsync(8000));
  expect(refreshes).toHaveLength(before);
  await act(async () => screen().onNew());
  expect(location.pathname).toBe("/");
  expect(screen().state).toEqual({ step: "unconfirmed" }); // where the wait goes on
});

test("a chosen photo is still there after a visit to the sign-in page, for the same visitor only", async () => {
  const visitor = (email: string) => ({ left: 1, account: { email, credits: 0, canBuy: true as const } });
  /** Somebody opens the home page and leaves it again. */
  const visit = async (email: string) => {
    const { root, screen } = await arrive(visitor(email));
    const { photo } = screen();
    await act(async () => root.unmount());
    return photo;
  };
  const { root, screen } = await arrive(visitor("ada@example.com"));
  await act(async () => screen().onPhoto!(photo));
  await act(async () => root.unmount());
  expect(await visit("ada@example.com")).toMatch(/^blob:/);
  expect(await visit("bob@example.com")).toBeFalsy();
  expect(await visit("ada@example.com")).toBeFalsy();
});

test.each([["a photo", photo, true], ["no photo", new File(["words"], "a.txt", { type: "text/plain" }), false]])("%s dropped on a finished sprite is there again when its visitor leaves before the machine is back: %#", async (_, file, stays) => {
  const { root, screen } = await arrive({ left: 1 });
  await act(async () => screen().onDropped!(file));
  await act(async () => root.unmount());
  expect(!!(await arrive({ left: 1 })).screen().photo).toBe(stays);
});

test("a chosen photo is also there again when its last try ended in an error", async () => {
  answer = () => ({ error: "too-many" });
  const page = await open({ left: 1 });
  await page.press();
  expect(page.screen().state).toMatchObject({ step: "error" });
  await act(async () => pages[0].unmount());
  expect((await arrive({ left: 1 })).screen().photo).toMatch(/^blob:/);
});

test("a member's chosen photo goes when they sign out, and isn't there for the next guest", async () => {
  const guest = { left: 1, account: "guest" as const };
  const { root, show, screen } = await arrive({ left: 1, account: { email: "ada@example.com", credits: 0, canBuy: true } });
  await act(async () => screen().onPhoto!(photo));
  expect(screen().photo).toMatch(/^blob:/);
  await show(guest);
  expect(screen().photo).toBeUndefined();
  await act(async () => root.unmount());
  expect((await arrive(guest)).screen().photo).toBeUndefined();
});

test("a payment that is confirmed under a policy page is there on the way back, with the photo", async () => {
  await (await pays()).leave();
  at("/?coins=wait");
  const { screen, show } = await arrive({ left: 0, credits: 0 });
  at("/privacy");
  await show({ left: 30, credits: 30 });
  expect(screen().state).toEqual({ step: "unconfirmed" });
  expect(location.pathname).toBe("/privacy");
  at("/?coins=wait");
  await show({ left: 30, credits: 30 });
  expect(screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), state: { step: "ready", added: 30 } });
  expect(location.search).toBe("");
});

test("on the way back from the page with the prices the packs are still out, and the photo is there", async () => {
  const NONE_LEFT = { left: 0, credits: 0, account: "guest" as const };
  const { screen, show } = await arrive(NONE_LEFT);
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onBuying!(true));
  const before = screen().photo;
  at("/pricing");
  await show(NONE_LEFT);
  at("/");
  await show(NONE_LEFT);
  expect(screen()).toMatchObject({ photo: before, buying: true, state: { step: "ready" } });
});

test("a link home from a policy page doesn't end the wait for a payment", async () => {
  await (await pays()).leave();
  at("/?coins=wait");
  const { screen, show } = await arrive({ left: 0, credits: 0 });
  at("/privacy");
  await show({ left: 0, credits: 0 });
  at("/");
  await show({ left: 0, credits: 0 });
  expect(screen()).toMatchObject({ buying: false, state: { step: "unconfirmed" } });
  await show({ left: 30, credits: 30 });
  expect(screen().state).toEqual({ step: "ready", added: 30 });
  expect(location.search).toBe("");
});

/** A payment isn't confirmed yet, and the home page has said so. */
async function waits(home: Arrival = NO_COINS) {
  await (await pays()).leave();
  at("/?coins=wait");
  const page = await arrive(home);
  expect(page.screen().state).toEqual({ step: "unconfirmed" });
  expect(location.search).toBe("");
  return { ...page, leave: () => act(async () => page.root.unmount()) };
}

// "/" is where a sprite's page leads, by "Make your own" and the site's name.
test.each(["/", "/?from=a-link", "/?coins=added"])("the home page opened anew at %s goes on waiting for a payment, until the coins are there", async (address) => {
  await (await waits()).leave();
  at(address);
  const { screen, show } = await arrive(NO_COINS);
  expect(screen()).toMatchObject({ buying: false, state: { step: "unconfirmed" } });
  await show({ ...NO_COINS, left: 30, credits: 30 });
  expect(screen().state).toEqual({ step: "ready", added: 30 });
  expect(sessionStorage.length).toBe(0);
});

test.each(["/", "/?from=a-link"])("a second checkout that was backed out of, with the way back to %s, leaves the wait for the first payment", async (address) => {
  await (await waits()).leave();
  await (await pays()).leave();
  at(address);
  const { screen, show } = await arrive(NO_COINS);
  expect(screen()).toMatchObject({ photo: expect.any(String), buying: false, state: { step: "unconfirmed" } });
  await show({ ...NO_COINS, left: 30, credits: 30 });
  expect(screen().state).toEqual({ step: "ready", added: 30 });
});

test("backing out of a second checkout after the half hour of the wait leads to the pack keys again", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await (await waits()).leave();
  await (await pays()).leave();
  vi.advanceTimersByTime(30 * 60_000);
  expect((await arrive(NO_COINS)).screen()).toMatchObject({ buying: true, state: { step: "ready" } });
});

test("a second payment that isn't confirmed either is waited for with its own time", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await (await waits()).leave();
  vi.advanceTimersByTime(29 * 60_000);
  await (await waits()).leave();
  vi.advanceTimersByTime(29 * 60_000);
  expect((await arrive(NO_COINS)).screen().state).toEqual({ step: "unconfirmed" });
});

test("a page from before the payment, shown again by the browser's Back, waits too and puts the keys away", async () => {
  const { screen } = await pays();
  expect(screen().buying).toBe(true);
  sessionStorage.setItem("coins-wait", JSON.stringify({ by: "guest", had: 0, attempt: "", until: Date.now() + 60_000 })); // from the page after it
  await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  expect(screen()).toMatchObject({ buying: false, state: { step: "unconfirmed" } });
});

test("the wait on an open page ends after half an hour, once a last look brought no coins, and the packs can be opened", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const { screen } = await waits();
  const look = async () => {
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await act(refreshed);
  };
  for (let looks = 0; looks < 58; looks++) await look();
  expect(screen().state).toEqual({ step: "unconfirmed" });
  for (let i = 0; i < 3; i++) await look();
  expect(screen()).toMatchObject({ buying: false, state: { step: "ready" } });
  expect(sessionStorage.length).toBe(0);
  const before = refreshes.length;
  await look();
  expect(refreshes.length).toBe(before);
  await act(async () => screen().onBuying!(true));
  expect(screen().buying).toBe(true);
});

test.each<[string, number, State]>([
  ["without the coins ends the wait", 0, { step: "ready" }],
  ["with the coins says how many came", 30, { step: "ready", added: 30 }],
])("a page opened after that half hour %s", async (_, credits, state) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await (await waits()).leave();
  vi.advanceTimersByTime(30 * 60_000);
  const { screen } = await arrive({ ...NO_COINS, left: credits, credits });
  expect(screen()).toMatchObject({ buying: false, state });
  expect(screen().state).toEqual(state);
  expect(sessionStorage.length).toBe(0);
});

test("a link that only says coins are on their way shows nothing of it", async () => {
  at("/?coins=wait");
  const { screen } = await arrive({ left: 0, credits: 0 });
  expect(screen().state).toEqual({ step: "ready" });
  at("/");
});

test.each(["/?coins=wait", "/?coins=wait&attempt=null", "/?coins=wait&attempt=another"])("a link to %s starts no wait in a tab that left a checkout unpaid", async (address) => {
  await (await pays()).leave();
  history.replaceState(null, "", address);
  expect((await arrive(NO_COINS)).screen()).toMatchObject({ buying: true, state: { step: "ready" } });
  expect(sessionStorage.length).toBe(0);
});

test.each([["guest", "guest"], ["member", { email: "ada@example.com", credits: 0, canBuy: true }]] as [string, Account][])("the pack keys go away when a %s's coins come, so no coin is spent while the page says that there are none", async (_who, account) => {
  await (await pays({ account })).leave();
  at("/?coins=wait");
  const { screen, show } = await arrive({ left: 0, credits: 0, account });
  await act(async () => screen().onBuying!(true)); // the slot can still be pressed while the payment is waited for
  expect(screen().buying).toBe(true);
  await show({ left: 30, credits: 30, account });
  expect(screen()).toMatchObject({ buying: false, state: { step: "ready", added: 30 } });
  expect(screen().checkout).toEqual({});
  await show({ left: 0, credits: 0, account }); // all of them spent
  expect(screen().buying).toBe(false);
});

test("a file that isn't a photo doesn't end the wait for a payment", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  await (await pays()).leave();
  at("/?coins=wait");
  const { screen, show } = await arrive({ left: 0, credits: 0, account: "guest" });
  await act(async () => screen().onPhoto!(new File(["words"], "a.txt", { type: "text/plain" })));
  expect(screen().state).toEqual({ step: "error", error: "not-a-photo" });
  const before = refreshes.length;
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(refreshes.length).toBe(before + 1);
  await act(async () => screen().onPhoto!(photo));
  expect(screen().state).toEqual({ step: "unconfirmed" });
  await show({ left: 30, credits: 30, account: "guest" });
  expect(screen().state).toEqual({ step: "ready", added: 30 });
});

/** Holds the next checkout until `go` at one of its waits. */
function hold(when: string) {
  let go = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  if (when === "the photo is made ready") vi.mocked(shrink).mockImplementationOnce(async (file) => (await held, file));
  if (when === "the checkout is asked for") buyPack.mockImplementationOnce(async () => (await held, "https://checkout.stripe.com/c/1"));
  if (when === "a checkout that fails is asked for") buyPack.mockImplementationOnce(async () => (await held, null));
  if (when === "the photo is written down")
    vi.stubGlobal(
      "FileReader",
      class {
        result = "data:image/jpeg;base64,YQ==";
        onload = () => {};
        readAsDataURL = () => void held.then(() => this.onload());
      },
    );
  return () => go();
}

test.each(["the photo is made ready", "the checkout is asked for", "a checkout that fails is asked for", "the photo is written down"])("Back while %s goes no further, and nothing stays kept", async (when) => {
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  buyPack.mockClear();
  const go = hold(when);
  const { screen } = await arrive({ left: 0, credits: 0, account: "guest" });
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onBuying!(true));
  await act(async () => void screen().onPack!(30));
  await act(async () => screen().onBuying!(false));
  await act(async () => go());
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(assign).not.toHaveBeenCalled();
  expect(buyPack).toHaveBeenCalledTimes(when === "the photo is made ready" ? 0 : 1);
  expect(sessionStorage.length).toBe(0);
  expect(screen()).toMatchObject({ buying: false, state: { step: "ready" } });
  expect(screen().checkout).toEqual({});
  assign.mockRestore();
});

test("a sign-out while the photo is written down goes no further either, and nothing stays kept", async () => {
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  const go = hold("the photo is written down");
  const { screen } = await arrive({ left: 0, credits: 0, account: { email: "ada@example.com", credits: 0, canBuy: true } });
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onBuying!(true));
  await act(async () => void screen().onPack!(30));
  await until(() => sessionStorage.getItem("attempt-left") !== null);
  forgetBuyer();
  await act(async () => go());
  await until(() => !screen().checkout!.opening);
  expect(assign).not.toHaveBeenCalled();
  expect(sessionStorage.length).toBe(0);
  assign.mockRestore();
});

test("Back with the browser on its way loads the home page again, with the photo and without the pack keys", async () => {
  const replace = vi.spyOn(location, "replace").mockImplementation(() => {});
  const page = await pays();
  await act(async () => page.screen().onBuying!(false));
  expect(replace).toHaveBeenCalledExactlyOnceWith("/");
  replace.mockRestore();
  await page.leave();
  const kept = Object.entries(sessionStorage);
  const other = await arrive({ left: 0, credits: 0, account: { email: "bob@example.com", credits: 0, canBuy: true } });
  expect(other.screen().photo).toBeUndefined(); // somebody else in that tab
  for (const [key, value] of kept) sessionStorage.setItem(key, value);
  const { screen } = await arrive({ left: 0, credits: 0, account: "guest" });
  expect(screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), buying: false, state: { step: "ready" } });
  expect(sessionStorage.length).toBe(0);
});

const SIZE = { width: 80, height: 80 };
const boxed = (page: { screen: () => ComponentProps<typeof SpriteScreen> }) => page.screen().sprites!.map(({ run, sprite }) => [run, sprite]);

test("the box follows the sprites that others draw, until each has ended", async () => {
  const page = await arrive({ left: 1, sprites: [{ run: "b", minutes: 1 }, { run: "a", minutes: 2 }, { run: "old", size: SIZE, minutes: 9 }] });
  expect(page.screen().state).toEqual({ step: "ready" });
  expect(boxed(page)).toEqual([["b", undefined], ["a", undefined], ["old", "/api/sprite/old"]]);
  outcome = started;
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/sprite?run=b", "/api/sprite?run=a"]);
  expect(refreshes).toHaveLength(0);
  outcome = (run) => (run === "a" ? { run, state: "done", sprite: "data:,", scaled: "data:,", until: "January 26, 2027" } : started(run));
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(refreshes).toHaveLength(1);
  await page.show({ left: 1, sprites: [{ run: "old", size: SIZE, minutes: 9 }] });
  fetch.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(fetch).not.toHaveBeenCalled();
});

test("what the machine shows isn't in the box, nor what of it failed, and it is there with the next photo", async () => {
  const page = await open({ left: 1 });
  await page.press();
  const { run } = page.screen().state as { run: string };
  const old = { run: "old", size: SIZE, minutes: 9 };
  await page.refresh({ left: 0, sprites: [{ run, minutes: 0 }, old] });
  expect(boxed(page)).toEqual([["old", "/api/sprite/old"]]);
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  await page.hear();
  expect(page.screen().state.step).toBe("error");
  expect(boxed(page)).toEqual([["old", "/api/sprite/old"]]); // the page hasn't been read again yet

  await page.press();
  const { run: second } = page.screen().state as { run: string };
  outcome = (run) => ({ run, state: "done", sprite: "data:,", scaled: "data:,", until: "January 26, 2027" });
  await page.hear();
  await page.refresh({ left: 0, sprites: [{ run: second, size: SIZE, minutes: 0 }, old] });
  expect(boxed(page)).toEqual([["old", "/api/sprite/old"]]);
  await act(async () => page.screen().onNew());
  expect(boxed(page)).toEqual([[second, `/api/sprite/${second}`], ["old", "/api/sprite/old"]]);
});

test("after a reload before the start's answer the page looks until the sprite is in the box, and starts nothing", async () => {
  sessionStorage.setItem("sprite-run", "sent");
  const page = await arrive({ left: 1 });
  expect(page.screen().state).toEqual({ step: "ready" });
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(refreshes).toHaveLength(1);
  await page.show({ left: 0, sprites: [{ run: "sent", minutes: 0 }] });
  await act(refreshed);
  outcome = started;
  await act(() => vi.advanceTimersByTimeAsync(8000));
  expect(refreshes).toHaveLength(0);
  expect(starts()).toBe(0);
});

test("somebody who comes back to the tab long after such a reload still gets a last look", async () => {
  sessionStorage.setItem("sprite-run", "sent");
  await arrive({ left: 1 });
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(refreshes).toHaveLength(0);
  hidden.mockRestore();
  for (let i = 0; i < 2; i++) await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(refreshes).toHaveLength(1);
});

test("a home page opened after a finished sprite shows the empty machine, and stays that way when it has been read again", async () => {
  const page = await arrive({ left: 0, sprites: [{ run: "just made", size: SIZE, minutes: 0 }] });
  for (let i = 0; i < 2; i++) {
    expect(page.screen()).toMatchObject({ photo: undefined, state: { step: "ready" } });
    expect(boxed(page)).toEqual([["just made", "/api/sprite/just made"]]);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    await page.show({ left: 0, sprites: [{ run: "just made", size: SIZE, minutes: 1 }] });
  }
});

test("the browser's Back from a second checkout goes on waiting for the first payment", async () => {
  await (await pays()).leave();
  at("/?coins=wait");
  const { screen, show } = await arrive({ left: 0, credits: 0, account: "guest" });
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  await act(async () => screen().onBuying!(true));
  await act(async () => screen().onPack!(10));
  await until(() => assign.mock.calls.length > 0);
  assign.mockRestore();
  await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  expect(screen()).toMatchObject({ state: { step: "unconfirmed" } });
  expect(screen().checkout).toEqual({});
  expect(sessionStorage.getItem("photo")).toBeNull();
  await show({ left: 30, credits: 30, account: "guest" });
  expect(screen()).toMatchObject({ buying: false, state: { step: "ready", added: 30 } });
});

test("Back at the last moment of a second checkout goes on waiting for the first payment", async () => {
  await (await pays()).leave();
  at("/?coins=wait");
  const replace = vi.spyOn(location, "replace").mockImplementation(() => {});
  const page = await pays();
  await act(async () => page.screen().onBuying!(false));
  expect(replace).toHaveBeenCalledExactlyOnceWith("/");
  replace.mockRestore();
  await page.leave();
  const { screen, show } = await arrive({ left: 0, credits: 0, account: "guest" });
  expect(screen()).toMatchObject({ buying: false, state: { step: "unconfirmed" } });
  await show({ left: 30, credits: 30, account: "guest" });
  expect(screen().state).toEqual({ step: "ready", added: 30 });
});

test("the browser leaves only once the page that a guest's answer brings is all there, because Safari shows an error page otherwise", async () => {
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  let bring: (page: Promise<void>) => void;
  let arrives = () => {};
  /** Takes a page in as Next.js does, as a transition that waits for the rest of it. */
  const Router = () => {
    const [page, setPage] = useState<Promise<void>>();
    bring = (next) => startTransition(() => setPage(next));
    if (page) use(page);
    const known = page ? undefined : 0; // the database doesn't answer for the page that comes
    return createElement(SpriteMaker, { forSale: true, left: known, credits: known, account: "guest" });
  };
  buyPack.mockImplementationOnce(async () => {
    bring(new Promise((resolve) => (arrives = resolve)));
    return "https://checkout.stripe.com/c/1";
  });
  const root = createRoot(document.createElement("div"));
  pages.push(root);
  await act(async () => root.render(createElement(Router)));
  await act(async () => vi.mocked(SpriteScreen).mock.lastCall![0].onPack!(30));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(assign).not.toHaveBeenCalled();
  await act(async () => arrives());
  expect(assign).toHaveBeenCalledExactlyOnceWith("https://checkout.stripe.com/c/1");
  expect(sessionStorage.getItem("credits-before")).toBe("0"); // as at the press
  assign.mockRestore();
});

/** The `x-attempt` that went along with each photo. */
const sentAlong = () => fetch.mock.calls.flatMap(([url, init]) => (url === "/api/sprite" ? [new Headers(init!.headers).get("x-attempt")] : []));
const NO_COINS: Arrival = { left: 0, credits: 0, account: "guest" };

test.each([["make key", true], ["coin slot", false]] as const)("the %s starts an attempt, and the checkout gets its number", async (by, chooses) => {
  buyPack.mockClear();
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  const { screen } = await arrive(NO_COINS);
  if (chooses) await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onBuying!(true, by));
  const [{ attempt }] = reports();
  await act(async () => screen().onPack!(30));
  await until(() => assign.mock.calls.length > 0);
  assign.mockRestore();
  expect(reports()).toEqual([
    { attempt, stage: "start", detail: by, photo: chooses },
    { attempt, stage: "start", detail: by, photo: chooses, pack: 30 }, // the whole of it, in case the first is lost
  ]);
  expect(buyPack).toHaveBeenCalledWith("/", true, 30, { attempt, detail: by, photo: chooses });
});

const SOME: Arrival = { left: 4, credits: 3, account: "guest" };

test.each<[string, Arrival, boolean]>([
  ["a guest", SOME, true],
  ["a member", { ...SOME, account: { email: "ada@example.com", credits: 3, canBuy: true } }, false],
])("with coins left the slot opens the dialog, and its packs lead %s to the same checkout and back with the photo", async (_who, home, asGuest) => {
  buyPack.mockClear();
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  const { screen } = await arrive(home);
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onBuying!(true, "coin slot"));
  expect(screen()).toMatchObject({ buying: false, dialog: true });
  await act(async () => screen().onPack!(30));
  await until(() => assign.mock.calls.length > 0);
  assign.mockRestore();
  expect(buyPack).toHaveBeenCalledExactlyOnceWith("/", asGuest, 30, { attempt: expect.any(String), detail: "coin slot", photo: true });
  at("/?coins=added");
  const back = await arrive({ ...home, left: 34, credits: 33 });
  expect(back.screen()).toMatchObject({ dialog: false, photo: expect.any(String), state: { step: "ready", added: 30 } });
});

test("with none left the slot brings out the pack keys and no dialog", async () => {
  const { screen } = await arrive(NO_COINS);
  await act(async () => screen().onBuying!(true, "coin slot"));
  expect(screen()).toMatchObject({ buying: true, dialog: false });
});

test.each<[string, Arrival]>([["the dialog", SOME], ["the pack keys", NO_COINS]])("a checkout from %s is off when somebody else is here by the time it opens", async (_from, home) => {
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  const as = (email: string): Arrival => ({ ...home, account: { email, credits: home.credits!, canBuy: true } });
  const { screen, show } = await arrive(as("ada@example.com"));
  let opens!: (address: string) => void;
  buyPack.mockReturnValueOnce(new Promise((resolve) => (opens = resolve)));
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onBuying!(true, "coin slot"));
  await act(async () => screen().onPack!(10));
  await show(as("bob@example.com"));
  expect(screen()).toMatchObject({ dialog: false, photo: undefined });
  await act(async () => opens("https://checkout.stripe.com/c/1"));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(assign).not.toHaveBeenCalled();
  assign.mockRestore();
  expect(Object.keys(sessionStorage)).toEqual([]);
});

test("closing the dialog ends its checkout, and a photo that can't be read closes it", async () => {
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  const { screen } = await arrive(SOME);
  let opens!: (address: string) => void;
  buyPack.mockReturnValueOnce(new Promise((resolve) => (opens = resolve)));
  await act(async () => screen().onBuying!(true, "coin slot"));
  await act(async () => screen().onPack!(10));
  await act(async () => screen().onBuying!(false));
  await act(async () => opens("https://checkout.stripe.com/c/1"));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(assign).not.toHaveBeenCalled();
  assign.mockRestore();
  await act(async () => screen().onPhoto!(photo));
  vi.mocked(shrink).mockResolvedValueOnce("not-a-photo");
  await act(async () => screen().onBuying!(true, "coin slot"));
  await act(async () => screen().onPack!(10));
  expect(screen()).toMatchObject({ dialog: false, state: { step: "error", error: "not-a-photo" } });
});

/** Presses for a sprite and hears that the free one is used up. The page still shows the count from before until `refreshed`. */
async function late(before: Arrival, after: Arrival, forSale = true) {
  answer = () => ({ error: "free-used" });
  const page = await arrive({ ...before, forSale } as Arrival);
  await act(async () => page.screen().onPhoto!(photo));
  await act(async () => page.screen().onMake());
  expect(page.screen()).toMatchObject({ buying: false, state: { step: "checking" } }); // nothing is said from the old count
  await page.show({ ...after, forSale } as Arrival);
  await act(refreshed);
  return page;
}
const FREE: Arrival = { ...NO_COINS, left: 1 };
const MEMBER: Account = { email: "ada@example.com", credits: 0, canBuy: true };

test.each<[string, Arrival, Arrival]>([
  ["a guest", FREE, NO_COINS],
  ["a member", { ...FREE, account: MEMBER }, { ...NO_COINS, account: MEMBER }],
  ["somebody whose count wasn't known", { ...NO_COINS, left: undefined, credits: undefined }, NO_COINS],
  ["somebody whose free sprite still isn't known", { ...NO_COINS, left: undefined }, { ...NO_COINS, left: undefined }],
  ["somebody whose coins went in another tab", { ...NO_COINS, left: 3, credits: 3 }, NO_COINS],
])("when the free sprite has gone meanwhile, the pack keys come out by themselves for %s", async (_who, before, after) => {
  const { screen, show } = await late(before, after);
  expect(screen()).toMatchObject({ buying: true, photo: expect.any(String), left: after.left, state: { step: "ready" } });
  await show(after);
  expect(reports()).toMatchObject([{ stage: "start", detail: "make key", photo: true }]);
  await act(async () => screen().onBuying!(false));
  expect(screen()).toMatchObject({ buying: false, photo: expect.any(String), state: { step: "ready" } }); // and they stay away
});

test("a pack bought after the free sprite has gone brings the photo back, as one attempt", async () => {
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  const { screen } = await late(FREE, NO_COINS);
  await act(async () => screen().onPack!(30));
  await until(() => assign.mock.calls.length > 0);
  assign.mockRestore();
  expect(new Set(reports().map(({ attempt }) => attempt)).size).toBe(1);
  at("/?coins=added");
  const back = await arrive({ left: 30, credits: 30, account: "guest" });
  expect(back.screen()).toMatchObject({ photo: expect.any(String), state: { step: "ready", added: 30 } });
});

test.each<[string, Arrival, boolean]>([
  ["nothing is for sale", NO_COINS, false],
  ["nobody knows the coins", { ...NO_COINS, left: undefined, credits: undefined }, true],
])("when the free sprite has gone meanwhile and %s, the page says so", async (_why, after, forSale) => {
  const { screen } = await late({ ...after, left: 1 }, after, forSale);
  expect(screen()).toMatchObject({ buying: false, left: after.left, state: { step: "error", error: "free-used" } });
  expect(reports()).toEqual([]);
});

test("each time the keys come out is an attempt of its own, and so is a press after a checkout that didn't open", async () => {
  const { screen } = await arrive(NO_COINS);
  for (const open of [true, false, true]) await act(async () => screen().onBuying!(open, open ? "coin slot" : undefined));
  buyPack.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  await act(async () => screen().onPack!(10));
  await act(async () => screen().onPack!(10));
  expect(reports().map(({ detail, pack }) => [detail, pack])).toEqual([["coin slot", undefined], ["coin slot", undefined], ["coin slot", 10], ["again", 10]]);
  const [first, second, pressed, third] = reports().map(({ attempt }) => attempt);
  expect(pressed).toBe(second);
  expect(new Set([first, second, third]).size).toBe(3);
});

test("back without paying is reported once, and back from paying isn't: the server knows that", async () => {
  await (await pays()).leave();
  const { attempt } = reports()[0];
  const kept = Object.entries(sessionStorage);
  fetch.mockClear();
  await arrive(NO_COINS);
  await arrive(NO_COINS);
  expect(reports()).toEqual([{ attempt, stage: "back", detail: "cancelled" }]);
  for (const address of ["/?coins=added", "/?coins=wait"]) {
    fetch.mockClear();
    for (const [key, value] of kept) sessionStorage.setItem(key, value);
    at(address);
    await arrive(address.endsWith("added") ? { ...NO_COINS, left: 30, credits: 30 } : NO_COINS);
    expect(reports()).toEqual([]);
  }
  at("/");
});

test("the browser's Back to the page as it was left is reported too", async () => {
  await pays();
  const { attempt } = reports()[0];
  await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  expect(reports().at(-1)).toEqual({ attempt, stage: "back", detail: "cancelled" });
});

test("the sprite that was paid for goes with its attempt, past a warning too, and the next one doesn't", async () => {
  await (await pays()).leave();
  const { attempt } = reports()[0];
  at("/?coins=added");
  const { screen } = await arrive({ ...NO_COINS, left: 30, credits: 30 });
  answer = () => ({ warning: "unclear" });
  await act(async () => screen().onMake());
  answer = () => ({ error: "failed" });
  await act(async () => screen().onMake());
  await act(async () => screen().onMake());
  expect(sentAlong()).toEqual([attempt, attempt, null]);
});

test.each([["as it was left", false], ["loaded again", true]])("backing out of a second checkout while the first payment is waited for ends the second only, on the page %s", async (_, again) => {
  await (await pays()).leave();
  const first = reports()[0].attempt;
  at("/?coins=wait");
  const page = await pays({}, false); // with the photo that is there again
  const second = reports().at(-1)!.attempt;
  expect(second).not.toBe(first);
  fetch.mockClear();
  let { screen, show } = page;
  if (again) {
    await page.leave();
    ({ screen, show } = await arrive(NO_COINS));
  } else await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  expect(reports()).toEqual([{ attempt: second, stage: "back", detail: "cancelled" }]);
  await show({ ...NO_COINS, left: 30, credits: 30 });
  if (!screen().photo) return expect(sessionStorage.length).toBe(0); // the first payment's photo is only on the page as it was left
  await act(async () => screen().onMake());
  expect(sentAlong()).toEqual([first]);
});

test.each([["as it was left", false], ["loaded again", true]])("backing out of a checkout while an earlier payment is waited for is reported, on the page %s", async (_, again) => {
  startWait({ by: "guest", had: 0, attempt: "" }); // all that is left here of that payment
  at("/?coins=wait");
  const page = await pays();
  const { attempt } = reports()[0];
  fetch.mockClear();
  let { screen, show } = page;
  if (again) {
    await page.leave();
    ({ screen, show } = await arrive(NO_COINS));
  } else await act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));
  expect(reports()).toEqual([{ attempt, stage: "back", detail: "cancelled" }]);
  await show({ ...NO_COINS, left: 10, credits: 10 });
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onMake());
  expect(sentAlong()).toEqual([null]);
  expect(sessionStorage.length).toBe(0);
});

test("the same photo's drawing from another tab is shown, and when it fails nothing of this tab came back", async () => {
  answer = () => ({ run: "another tab's", state: "running" });
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  const page = await open({ left: 2 });
  await page.press();
  expect(page.screen().state).toMatchObject({ step: "drawing", run: "another tab's" });
  await page.hear();
  expect(page.screen()).toMatchObject({ cameBack: false, state: { step: "error", error: "failed" } });
});

test("another photo than the one that waited goes without the attempt", async () => {
  await (await pays()).leave();
  at("/?coins=added");
  const { screen } = await arrive({ ...NO_COINS, left: 30, credits: 30 });
  await act(async () => screen().onPhoto!(photo));
  await act(async () => screen().onMake());
  expect(sentAlong()).toEqual([null]);
});

const finished = (run: string): SpriteReply => ({ run, state: "done", sprite: "data:,", scaled: "data:,", until: "January 26, 2027" });
const runOf = (page: { screen: () => { state: unknown } }) => (page.screen().state as { run: string }).run;

test("a sprite has its address from the start on, with the photo still there, and New photo leads home from it", async () => {
  outcome = finished;
  const page = await open({ left: 1 });
  await page.press();
  const address = `/sprite/${runOf(page)}`;
  expect(location.pathname).toBe(address);
  await page.hear();
  expect(page.screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), state: { step: "done" } });
  expect(location.pathname).toBe(address);
  expect(refreshes).toHaveLength(0); // it would bring the sprite's own page, without the photo
  await act(async () => page.screen().onNew());
  expect(location.pathname).toBe("/");
  expect(page.screen()).toMatchObject({ photo: undefined, state: { step: "ready" } });
  expect(refreshes).toHaveLength(1); // for the coins
});

test("a link that is pressed while the sprite still goes after New photo keeps its address", async () => {
  outcome = finished;
  const page = await open({ left: 1 });
  await page.press();
  await page.hear();
  await act(async () => page.screen().onLeave!());
  expect(location.pathname).toBe("/");
  expect(page.screen().state).toMatchObject({ step: "done" }); // still on its way out
  history.pushState(null, "", "/account"); // the link
  await act(async () => page.screen().onNew());
  expect(location.pathname).toBe("/account");
  expect(page.screen()).toMatchObject({ photo: undefined, state: { step: "ready" } });
});

test("a failed drawing gives the address back, and the home page has the message", async () => {
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  const page = await open({ left: 1 });
  await page.press();
  expect(location.pathname).toMatch(/^\/sprite\//);
  await page.hear();
  expect(location.pathname).toBe("/");
  expect(page.screen().state).toMatchObject({ step: "error", error: "failed" });
});

test("a drawing that fails under a policy page has its message on the way back, with the photo", async () => {
  outcome = (run) => ({ run, state: "failed", error: "failed" });
  const page = await open({ left: 1 });
  await page.press();
  const address = location.pathname;
  history.pushState(null, "", "/privacy");
  await page.hear();
  expect(location.pathname).toBe("/privacy");
  expect(refreshes).toHaveLength(0); // it would load everything anew
  history.replaceState(null, "", address); // Back
  await page.refresh({ left: 1 });
  expect(location.pathname).toBe("/");
  expect(page.screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), state: { step: "error", error: "failed" } });
});

test("without an answer to the start the address waits for the sprite, because there may be none", async () => {
  outcome = finished;
  const page = await open({ left: 1 });
  fetch.mockImplementationOnce(async () => Promise.reject(new TypeError("offline")));
  await page.press();
  expect(location.pathname).toBe("/");
  await page.hear();
  expect(location.pathname).toBe(`/sprite/${runOf(page)}`);
});

test("Back to an earlier sprite reads its page, and starts nothing", async () => {
  const page = await open({ left: 1 });
  history.pushState(null, "", "/sprite/earlier");
  await page.refresh({ left: 1 });
  expect(router.replace).toHaveBeenCalledExactlyOnceWith("/sprite/earlier"); // a refresh would mix up the two pages
  expect(location.pathname).toBe("/sprite/earlier");
  expect(starts()).toBe(0);
});

test("Back and then Forward before the other sprite's page is there leave the site's name working", async () => {
  outcome = finished;
  const page = await open({ left: 1 });
  await page.press();
  await page.hear();
  const address = location.pathname;
  history.replaceState(null, "", "/sprite/earlier"); // Back
  await page.refresh({ left: 1 });
  history.replaceState(null, "", address); // Forward, and the page that Back asked for never came
  await page.refresh({ left: 1 });
  expect(page.screen().state).toMatchObject({ step: "done" });
  history.pushState(null, "", "/"); // the site's name
  await page.refresh({ left: 0 });
  expect(location.pathname).toBe("/");
  expect(page.screen()).toMatchObject({ photo: undefined, state: { step: "ready" } });
});

test("a photo dropped on the finished sprite leaves its address, and its drawing gets one of its own", async () => {
  outcome = finished;
  const page = await open({ left: 2 });
  await page.press();
  await page.hear();
  const first = location.pathname;
  await page.choose();
  expect(location.pathname).toBe("/");
  expect(page.screen()).toMatchObject({ photo: expect.stringMatching(/^blob:/), state: { step: "ready" } });
  await page.press();
  expect(location.pathname).toBe(`/sprite/${runOf(page)}`);
  expect(location.pathname).not.toBe(first);
  expect(router.replace).not.toHaveBeenCalled();
});

test("at a sprite's address the page doesn't ask about the visitor's others", async () => {
  outcome = finished;
  const page = await open({ left: 2, sprites: [{ run: "other", minutes: 0 }] } as Home);
  await page.press();
  await page.hear();
  fetch.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(fetch).not.toHaveBeenCalled();
});

test("a link home from the finished sprite leads to an empty spot", async () => {
  outcome = finished;
  const page = await open({ left: 1 });
  await page.press();
  await page.hear();
  history.pushState(null, "", "/");
  await page.refresh({ left: 0 });
  expect(location.pathname).toBe("/");
  expect(page.screen()).toMatchObject({ photo: undefined, state: { step: "ready" } });
});

test("a drawing that failed on the sprite's own page says so on the home page, once", async () => {
  sessionStorage.setItem("sprite-failed", "refused");
  expect((await arrive(NO_COINS)).screen().state).toMatchObject({ step: "error", error: "refused" });
  expect((await arrive(NO_COINS)).screen().state).toMatchObject({ step: "ready" });
});

test("a report that gets no answer stops nothing", async () => {
  fetch.mockImplementation(async () => Promise.reject(new TypeError("blocked")));
  expect((await pays()).gone).toBe("https://checkout.stripe.com/c/1");
});
