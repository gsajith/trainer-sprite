// @vitest-environment happy-dom
// @vitest-environment-options {"url": "https://site.test/", "settings": {"enableIframePageLoading": true}}
import { gunzipSync } from "node:zlib";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { AccountView } from "@/app/account/account-view";
import { Confirm } from "@/app/sign-in/link/confirm";
import { drawPicture } from "@/app/machine/picture";
import { newAttempt } from "@/app/report-stage";
import { SpriteScreen } from "@/app/sprite-screen";
import type { Box } from "./jev";
import type { SpriteReply } from "./sprite-api";
import { cleanAddress, inApp, recording, settings, startPostHog } from "./posthog";

const router = { refresh: () => {} };
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => router, usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/app/sign-in/link/actions", () => ({ openLink: () => {} }));
vi.mock("@/app/account/actions", () => ({ deleteAccount: () => {} }));
vi.mock("@/app/actions", () => ({}));
vi.mock("@/app/lineup/figure", async (original) => ({ ...(await original<object>()), load: async () => null })); // happy-dom has no canvas to draw the sprite on

vi.mock("@/lib/shrink", async (original) => ({ ...(await original<object>()), shrink: async (file: Blob) => file }));
// Nor to read the photo and the sprite with, or to draw the finished picture on.
vi.mock("@/app/machine/picture", async (original) => ({
  ...(await original<object>()),
  readPhoto: async () => ({ width: 750, height: 1000 }),
  readPixels: async () => ({ width: 40, height: 96, data: new Uint8ClampedArray(40 * 96 * 4).fill(255) }), // upright, so it stands beside the person
  drawPicture: vi.fn(),
  pngPicture: async () => new Uint8Array(),
}));

const PHOTO = "blob:https://site.test/the-photo";
const SPRITE = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 96, 0, 0, 0, 96]).toString("base64")}`;
const EMAIL = "someone@example.com";
/** A style on a picture, which could say something about what is in it. */
const CROP = "12.34% 56.78%";
const RUN = "3f0c9d1e-5b7a-4c1e-9a53-0d6f1f1f2a11";
const TOKEN = "a-sign-in-token";
const nothing = () => {};
// The recorder looks for these. happy-dom has the names without the classes behind them.
for (const name of ["DOMTokenList", "NodeList"] as const) if (!window[name]) Object.defineProperty(window, name, { value: class { forEach() {} } });
// It reads the text of a page through the class that all nodes share, and there happy-dom has none to give.
let shared = Node.prototype;
while (!Object.hasOwn(shared, "textContent")) shared = Object.getPrototypeOf(shared);
Object.defineProperty(shared, "textContent", { configurable: true, get: function (this: Text) { return this.nodeType === 3 ? this.data : null; }, set: () => {} });
Object.defineProperty(document.documentElement, "style", { value: { scrollBehavior: "" } });

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

type Node = { tagName?: string; attributes?: Record<string, unknown>; childNodes?: Node[] };
const tags = (node: Node): Node[] => [node, ...(node.childNodes ?? []).flatMap(tags)];

/** An upload, which PostHog zips only when it is long. */
const unzip = (body: Uint8Array) => (body[0] === 0x1f ? gunzipSync(body).toString() : Buffer.from(body).toString());

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/** What a recording holds of a page: the page as it opens, then with `later` added to it, then a visitor who types and chooses a file. */
async function recorded(page: Parameters<typeof renderToStaticMarkup>[0], later: string) {
  vi.resetModules(); // the recorder remembers its last recording, and misses what changes in the next
  const { record } = await import("posthog-js/dist/rrweb");
  const events: { data: { node?: Node; adds?: { node: Node }[]; text?: string } }[] = [];
  document.body.innerHTML = `${renderToStaticMarkup(page)}<input id="typed"><input type="file" id="chosen">`;
  stop = record({ ...recording, emit: (event: (typeof events)[number]) => events.push(event) } as Parameters<typeof record>[0]);
  await settle();
  document.body.insertAdjacentHTML("afterbegin", later); // at the end happy-dom's recorder misses it
  await settle();
  for (const picture of document.querySelectorAll("img")) picture.style.objectPosition = CROP;
  await settle();
  for (const [id, value] of [["typed", "typed one"], ["chosen", "C:\\fakepath\\Anna Smith.jpg"]]) {
    const input = document.getElementById(id)!;
    Object.defineProperty(input, "value", { value });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  await settle();
  const first = document.body.firstElementChild!.localName;
  expect(events.some(({ data }) => data.adds?.some(({ node }) => node.tagName === first))).toBe(true); // it hears what is added
  expect(events.some(({ data }) => data.text === "*********")).toBe(true); // it hears what is typed
  const pictures = events.flatMap(({ data }) => [...(data.node ? [data.node] : []), ...(data.adds ?? []).map(({ node }) => node)].flatMap(tags)).filter(({ tagName }) => tagName === "img" || tagName === "canvas");
  return { held: JSON.stringify(events), pictures };
}

test("a recording has a blank box for the photo spot and the sprite, and still the rest of the page", async () => {
  const props = { pairs: [], forSale: true, photo: PHOTO, onPhoto: nothing, onNew: nothing, onMake: nothing };
  const chosen = createElement(SpriteScreen, { ...props, state: { step: "ready" } });
  const done = createElement(SpriteScreen, { ...props, state: { step: "done", run: RUN, sprite: SPRITE, scaled: SPRITE, until: "January 26, 2027", saved: false } });
  for (const [screen, words] of [[chosen, "Make my sprite"], [done, "Save as image"]] as const) {
    const { held, pictures } = await recorded(screen, `<img src="${PHOTO}" alt="${EMAIL}" style="object-position: ${CROP}"><img src="${SPRITE}"><canvas></canvas><div style="background: url(${PHOTO})" title="${SPRITE}"></div>`);
    expect(new Set(pictures.map(({ tagName }) => tagName))).toEqual(new Set(["img", "canvas"]));
    for (const { attributes } of pictures) expect(attributes).toHaveProperty("rr_width"); // the size of the box, which only a picture that is left out has
    expect(held).toContain(words);
    expect(held).not.toContain("56.78");
    expect(held).not.toContain("the-photo");
    expect(held).not.toContain("base64,");
    expect(held).not.toContain(EMAIL);
    stop?.();
  }
});

/** What a recording holds of the finished result with the person there, and where the visitor saw the sprite and the photo. */
async function recordedWith(person: Box) {
  vi.resetModules();
  document.body.innerHTML = ""; // the recorder leaves a frame of its own
  const { record } = await import("posthog-js/dist/rrweb");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const state = { step: "done", run: RUN, sprite: SPRITE, scaled: SPRITE, until: "January 26, 2027", saved: false, person } as const;
  await act(async () => root.render(createElement(SpriteScreen, { forSale: true, photo: PHOTO, onPhoto: nothing, onNew: nothing, onMake: nothing, state })));
  /** Until the files are there, which a recording shows: the keys are off without them. */
  const ready = () => vi.waitFor(() => expect(host.querySelector("a[download]")!.getAttribute("aria-disabled")).toBe("false"), 10_000);
  await ready();
  const events: object[] = [];
  stop = record({ ...recording, emit: (event: object) => events.push({ ...event, timestamp: 0 }) } as Parameters<typeof record>[0]);
  await settle();
  await act(async () => host.querySelector<HTMLElement>("[aria-label='Flip sprite']")!.click()); // the screen is drawn anew while it is recorded
  await ready();
  await settle();
  stop?.();
  const [, { stickers, behind }] = vi.mocked(drawPicture).mock.lastCall!;
  await act(async () => root.unmount());
  return { held: JSON.stringify(events), seen: { place: stickers[0].place, photo: behind && "place" in behind && behind.place } };
}

test("a recording of the finished result is the same wherever in the photo the person is", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ measureText: () => ({ width: 100 }), drawImage: nothing } as never); // for the name on the size slider, and the copy of a machine that goes
  // happy-dom gives nothing a size, and the picture is only drawn into one.
  vi.stubGlobal("ResizeObserver", class {
    constructor(private heard: (entries: object[]) => void) {}
    observe = () => this.heard([{ contentRect: { width: 270, height: 338 } }]);
    disconnect = nothing;
  });
  const one = await recordedWith({ top: 0.1, bottom: 0.5, left: 0.1, right: 0.2 });
  const other = await recordedWith({ top: 0.6, bottom: 0.9, left: 0.7, right: 0.9 });
  expect(one.seen.photo).not.toEqual(other.seen.photo);
  expect(one.seen.place).not.toEqual(other.seen.place);
  expect(one.held).toContain("Save as image");
  expect(one.held).toBe(other.held);
});

test("a recording has no email address, no sign-in token, no sprite's address and nothing that was typed", async () => {
  const account = createElement(AccountView, { email: EMAIL, credits: 7, canBuy: true });
  const confirm = createElement(Confirm, { email: EMAIL, current: "other@example.com", token: TOKEN, next: "/" });
  for (const screen of [account, confirm]) {
    const html = renderToStaticMarkup(screen);
    expect(html).toContain(EMAIL);
    const { held } = await recorded(screen, `<a href="/sprite/${RUN}" title="${EMAIL}">${EMAIL}</a><input type="hidden" value="${TOKEN}"><textarea>typed two</textarea>`);
    expect(held).toContain("***"); // where an address was
    for (const secret of [EMAIL, "other@example.com", RUN, TOKEN, "typed one", "typed two", "Anna Smith", "base64,"]) expect(held).not.toContain(secret);
    stop?.();
  }
});

test("an address with an apostrophe goes whole, and a sprite's id from any text or attribute", async () => {
  const id = RUN.toUpperCase();
  const { held } = await recorded(createElement("p", null, "mary.o'brien@example.com"), `<p data-page="/sprite/${RUN}" title="mary.o'brien@example.com">site.test/sprite/${RUN} ${id}</p>`);
  for (const secret of ["mary", "brien", RUN, id]) expect(held).not.toContain(secret);
});

test.each([
  ["https://site.test/sign-in/link?token=abc#x", "https://site.test/sign-in/link"],
  [`/sprite/${RUN}?x=1`, "/sprite/***"],
  [`https://site.test/Sprite/${RUN}`, "https://site.test/Sprite/***"],
  [`/%73prite/${RUN}`, "/***"],
  [`/sprite/%${RUN.charCodeAt(0).toString(16)}${RUN.slice(1)}`, "/***"],
  ["https://checkout.stripe.com/c/pay/cs_test_123", "https://checkout.stripe.com"],
  [PHOTO, ""],
  [SPRITE, ""],
  ["mailto:someone@example.com", ""],
])("the address %s is sent as %s", (address, sent) => {
  expect(cleanAddress(address)).toBe(sent);
});

test("an event is cleaned too, and names no place", () => {
  const properties = { $current_url: "https://site.test/sign-in/link?token=abc", $referrer: "https://checkout.stripe.com/c/pay/cs_test_123", note: `from ${EMAIL}`, count: 2 };
  expect(settings.before_send({ uuid: "1", event: "$snapshot", properties })!.properties).toEqual({ $current_url: "https://site.test/sign-in/link", $referrer: "https://checkout.stripe.com", note: "from ***", count: 2, $geoip_disable: true });
  expect(settings.before_send({ uuid: "1", event: "$pageleave", properties, $set_once: { $initial_referrer: EMAIL } })).toEqual({
    uuid: "1", event: "$pageleave", properties: { $current_url: "https://site.test/sign-in/link", language: "en", in_app: false, $geoip_disable: true },
  });
  expect(settings.before_send({ uuid: "1", event: "something else", properties })).toBeNull();
});

const APPLE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
test.each([
  [`${APPLE} Version/19.0 Mobile/15E148 Safari/604.1`, false],
  [`${APPLE} Mobile/15E148 SomeApp 300.0`, true],
  ["Mozilla/5.0 (Linux; Android 16; Pixel 9 Build/A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0 Mobile Safari/537.36", true],
  ["Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36", false],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36", false],
])("%s: in another app %s", (userAgent, there) => {
  expect(inApp({ userAgent })).toBe(there);
  expect(inApp({ userAgent, standalone: true })).toBe(there && userAgent.includes("wv")); // from the home screen
});

test("a whole visit: its steps in order, each with the source, the page's version and nothing personal", { timeout: 30_000 }, async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_PAGE_VERSION", "abc1234");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: (_, name) => (name === "measureText" ? () => ({ width: 100 }) : nothing), set: () => true }) as never);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: nothing, removeEventListener: nothing })); // without the machine's moves
  const visit = await import("./visit");
  const { startPostHog } = await import("./posthog");
  const { SpriteMaker } = await import("@/app/sprite-maker");
  const { AccountMenu } = await import("@/app/account");
  const { SignInForm } = await import("@/app/sign-in/sign-in-form");
  const posts: string[] = [];
  let answer: (run: string) => SpriteReply;
  let run = ""; // the page's own number for the drawing
  const asked = vi.fn(async (address: string | Request, init?: RequestInit) => {
    const url = String(address);
    if (url.endsWith("/country")) return Response.json({ country: "NZ" });
    if (url === "/api/sprite") return Response.json(answer((run = new Headers(init!.headers).get("x-run")!)));
    if (url.startsWith("/api/sprite")) return Response.json({ run, state: "done", sprite: SPRITE, scaled: SPRITE, until: "January 26, 2027" });
    if (url.includes("/relay/") && init?.body) posts.push(unzip(new Uint8Array(await new Response(init.body).arrayBuffer())));
    return Response.json({ hasFeatureFlags: false, supportedCompression: ["gzip", "gzip-js"] });
  });
  vi.stubGlobal("fetch", asked);
  window.fetch = asked as unknown as typeof window.fetch;
  for (const [name, value] of [["userAgent", "Mozilla/5.0 Chrome/159.0.0.0"], ["webdriver", false]]) Object.defineProperty(navigator, name as string, { configurable: true, value });
  const left: Blob[] = [];
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: (_: string, body: Blob) => left.push(body) > 0 });
  vi.spyOn(document, "referrer", "get").mockReturnValue(`https://forum.example.com/thread?by=${EMAIL}`);
  history.replaceState(null, "", `/?utm_source=forum&utm_term=account-1&utm_content=${EMAIL}&token=${TOKEN}&gclid=ad-click`);

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const show = (page: Parameters<typeof root.render>[0]) => act(async () => root.render(page));
  const key = (words: string) => [...host.querySelectorAll<HTMLElement>("button, a")].find((one) => !one.closest("[inert]") && (one.getAttribute("aria-label") ?? one.textContent)!.includes(words));
  const press = async (words: string) => {
    await vi.waitFor(() => expect(key(words), words).toBeTruthy(), 10_000);
    await act(async () => key(words)!.click());
  };
  const choose = () => act(async () => {
    const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["a photo"], "Anna Smith.jpg", { type: "image/jpeg" })] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const later = () => act(() => settle());

  visit.startVisit();
  await show(createElement(SpriteMaker, { forSale: true, left: 1, credits: 0, account: "guest" }));
  await press("Choose a photo"); // before PostHog is there
  await later();
  await startPostHog("phc_made_up");
  await choose();
  answer = () => ({ warning: "unclear" });
  await press("Make my sprite");
  await later();
  answer = (run) => ({ run, state: "running" });
  await press("Continue anyway");
  await vi.waitFor(async () => {
    await later();
    expect(host.querySelector("a[download]")?.getAttribute("aria-disabled")).toBe("false");
  }, 15_000);
  for (const words of ["Next scene", "Flip sprite", "Flip sprite"]) await press(words);
  await vi.waitFor(async () => {
    await later();
    expect(host.querySelector("a[download]")?.getAttribute("aria-disabled")).toBe("false");
  }, 5000);
  host.addEventListener("click", (event) => (event.target as Element).closest("a[download]") && event.preventDefault()); // happy-dom would open the file
  await press("Save as image");
  await press("New photo");
  await vi.waitFor(async () => (await later(), expect(key("Choose a photo")).toBeTruthy()), 5000);
  await show(createElement(SpriteMaker, { forSale: true, left: 0, credits: 0, account: "guest" }));
  await choose();
  await press("Make my sprite");
  await show(createElement(SignInForm, { google: false, next: "/", problem: null, send: async () => ({ error: null }) }));
  await press("Sign in with your email");
  await act(async () => void host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  visit.signsIn("email");
  await show(createElement(AccountMenu, { account: { email: EMAIL, credits: 1, canBuy: true } }));
  await later();
  for (const leaving of ["beforeunload", "pagehide", "unload"]) window.dispatchEvent(new Event(leaving));
  for (const body of left) posts.push(unzip(new Uint8Array(await body.arrayBuffer())));
  await act(async () => root.unmount());
  history.replaceState(null, "", "/");

  type Sent = { event: string; timestamp: string; properties: Record<string, unknown> };
  const events = posts.flatMap((post) => (JSON.parse(post) as { batch?: Sent[] }).batch ?? []).filter(({ event }) => event !== "$snapshot").sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)); // each upload is zipped in its own time
  const own = ["screen", "outcome", "leads_to", "edit", "file", "by"];
  const steps = events.filter(({ event }) => event !== "$pageview").map(({ event, properties }) => [event, ...own.flatMap((name) => (name in properties ? [properties[name]] : []))].join(": "));
  expect(events[0].event).toBe("$pageview");
  expect(steps).toEqual([
    "screen seen: start", "first press", "photo chooser opened", "photo chosen", "screen seen: photo",
    "make pressed: drawing", "screen seen: checking", "photo checked: warned", "screen seen: warned",
    "make pressed: drawing", "screen seen: checking", "screen seen: drawing", "sprite made", "screen seen: finished",
    "sprite edited: scene", "sprite edited: flip", "sprite saved: png", "make another pressed",
    "screen seen: start", "photo chosen", "screen seen: photo", "make pressed: packs", "screen seen: packs",
    "screen seen: sign-in", "screen seen: sign-in email", "sign-in asked: email", "screen seen: sign-in link sent", "sign-in finished: email", "$pageleave",
  ]);
  for (const step of ["first press", "screen seen"]) expect(events.find(({ event, properties }) => event === step && "seconds" in properties)!.properties.seconds).toBeGreaterThan(0);
  for (const { properties } of events) {
    expect(properties).toMatchObject({ utm_source: "forum", utm_term: "account-1", referring_site: "example.com", landing_path: "/", version: "abc1234", country: "NZ", language: "en", in_app: false, $browser: "Chrome", $device_type: "Desktop", $viewport_width: 1024 });
    expect(properties).not.toHaveProperty("utm_content");
  }
  expect([...new Set(events.flatMap((event) => Object.keys(event)))].sort()).toEqual(["event", "properties", "timestamp", "uuid"]);
  expect([...new Set(events.flatMap(({ properties }) => Object.keys(properties)))].sort()).toEqual([
    "$browser", "$current_url", "$device_type", "$geoip_disable", "$insert_id", "$lib", "$lib_version", "$pageview_id", "$pathname", "$prev_pageview_duration", "$prev_pageview_id", "$prev_pageview_max_content_percentage", "$prev_pageview_max_scroll", "$prev_pageview_max_scroll_percentage", "$prev_pageview_pathname",
    "$process_person_profile", "$session_id", "$time", "$viewport_height", "$viewport_width", "$window_id", "by", "country", "distinct_id", "edit", "file", "in_app", "landing_path", "language", "leads_to", "outcome", "referring_site", "screen", "seconds", "token", "utm_source", "utm_term", "version",
  ]);
  expect(run).not.toBe("");
  for (const secret of [EMAIL, run, TOKEN, "ad-click", "thread", "159.0.0.0", "Anna", "unclear"]) expect(posts.join()).not.toContain(secret);
});

test("a recording has no console messages and no network requests, whatever the project's settings in PostHog say", () => {
  expect(settings).toMatchObject({ enable_recording_console_log: false, capture_performance: { network_timing: false }, session_recording: { recordHeaders: false, recordBody: false } });
});

test("PostHog writes no cookie and nothing to the browser's storage, and an attempt to buy names the recording", async () => {
  const asked = vi.fn(async (...request: unknown[]) => (void request, Response.json({ hasFeatureFlags: false, sessionRecording: { endpoint: "/s/" } })));
  vi.stubGlobal("fetch", asked);
  window.fetch = asked as typeof window.fetch;
  const write = vi.spyOn(Storage.prototype, "setItem");
  const before = Storage.prototype.setItem;
  const cookie = vi.spyOn(document, "cookie", "set");
  expect(newAttempt("make key").recording).toBeUndefined();
  await startPostHog("phc_made_up");
  await vi.waitFor(() => expect(asked.mock.calls.map(([address]) => String(address)).join()).toContain("/relay/array/phc_made_up/config")); // it runs
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(newAttempt("make key").recording).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/); // PostHog takes no other kind of id
  expect(write).not.toHaveBeenCalled();
  expect(cookie).not.toHaveBeenCalled();
  expect([localStorage.length, sessionStorage.length, document.cookie]).toEqual([0, 0, ""]);
  expect(Storage.prototype.setItem).toBe(before); // the site itself can write again
});

test("a visitor who leaves before PostHog has sent anything still leaves a recording, zipped once so that it fits", async () => {
  const asked = vi.fn(async () => Response.json({ hasFeatureFlags: false, supportedCompression: ["gzip", "gzip-js"], sessionRecording: { endpoint: "/s/" } }));
  vi.stubGlobal("fetch", asked);
  window.fetch = asked as unknown as typeof window.fetch;
  const left: Blob[] = [];
  for (const [name, value] of [["userAgent", "Mozilla/5.0 Chrome/159.0.0.0"], ["webdriver", false]]) Object.defineProperty(navigator, name as string, { configurable: true, value }); // PostHog drops what a bot does
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: (_: string, body: Blob) => left.push(body) > 0 });
  document.body.innerHTML = `<style>${".a { color: red } ".repeat(200)}</style>`; // PostHog zips only what is long
  await startPostHog("phc_made_up");
  await vi.waitFor(() => expect(asked).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 300));
  for (const leaving of ["beforeunload", "pagehide", "unload"]) window.dispatchEvent(new Event(leaving)); // happy-dom lacks what tells PostHog that it knows pagehide
  const sent = (await Promise.all(left.map(async (body) => unzip(new Uint8Array(await body.arrayBuffer()))))).join();
  expect(sent).toContain("color: red");
});

const init = vi.fn();
const recorderLoaded = vi.fn();
function withoutTheRealOne() {
  vi.doMock("posthog-js/dist/module.slim.no-external", () => ({ default: { init } }));
  vi.doMock("posthog-js/dist/posthog-recorder", () => (recorderLoaded(), {}));
}

test("without a key the page loads no PostHog, asks for nothing and shows no error", async () => {
  withoutTheRealOne();
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", undefined);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const shown = [vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
  await import("@/instrumentation-client");
  await new Promise((resolve) => setTimeout(resolve, 50));
  for (const never of [init, recorderLoaded, fetch, ...shown]) expect(never).not.toHaveBeenCalled();
});

test("with a key the page starts PostHog with these settings", async () => {
  withoutTheRealOne();
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_made_up");
  await import("@/instrumentation-client");
  await vi.waitFor(() => expect(init).toHaveBeenCalledWith("phc_made_up", expect.objectContaining({ api_host: "/relay", persistence: "memory" })));
});
