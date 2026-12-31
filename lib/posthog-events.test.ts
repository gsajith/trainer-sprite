// @vitest-environment happy-dom
// @vitest-environment-options {"url": "https://site.test/"}
// Heatmaps, page errors and web vitals. In a file of its own, because the library can't be taken out of a page again and lib/posthog.test.ts would hear this one too.
import { gunzipSync } from "node:zlib";
import { afterEach, expect, test, vi } from "vitest";
import { cleanAddress, cleanWords, settings } from "./posthog";

const EMAIL = "someone@example.com";
const RUN = "3f0c9d1e-5b7a-4c1e-9a53-0d6f1f1f2a11";
const TOKEN = "aSignInTokenOfThirtyTwoLettersXY";
const PHOTO = "blob:https://site.test/the-photo";
const SPRITE = "data:image/png;base64,iVBORw0KGgo=";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** An upload, which PostHog zips only when it is long. */
const unzip = (body: Uint8Array) => (body[0] === 0x1f ? gunzipSync(body).toString() : Buffer.from(body).toString());
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/** What is sent of an event with these fields of its own, without what every event has. */
function sentOf(event: string, properties: Record<string, unknown>) {
  const sent = settings.before_send({ uuid: "1", event, properties });
  return sent && Object.fromEntries(Object.entries(sent.properties).filter(([name]) => !["language", "in_app", "$geoip_disable"].includes(name)));
}

test("a heatmap has the clicks on three pages and no address of another, and not where the mouse rested", () => {
  const at = (type: string, more = {}) => ({ x: 10.4, y: 20.6, target_fixed: false, type, ...more });
  const $heatmap_data = {
    [`https://site.test/?email=${EMAIL}`]: [at("click", { text: EMAIL }), at("mousemove")],
    "https://site.test/": [at("rageclick")],
    [`https://site.test/sign-in?next=/sprite/${RUN}`]: [at("deadclick")],
    "https://site.test/coins": [at("mousemove")],
    [`https://site.test/sprite/${RUN}`]: [at("click")],
    [`https://site.test/sign-in/link?token=${TOKEN}`]: [at("click")],
    "https://site.test/account": [at("click")],
  };
  const point = (type: string) => ({ x: 10, y: 21, target_fixed: false, type });
  expect(sentOf("$$heatmap", { $heatmap_data, $el_text: EMAIL })).toEqual({ $heatmap_data: { "https://site.test/": [point("click"), point("rageclick")], "https://site.test/sign-in": [point("deadclick")] } });
  expect(sentOf("$$heatmap", { $heatmap_data: { "https://site.test/account": [at("click")] } })).toBeNull();
});

test("how far a visitor scrolled is sent for those three pages only", () => {
  const scrolled = { $prev_pageview_max_scroll: 300, $prev_pageview_max_scroll_percentage: 0.5, $prev_pageview_max_content_percentage: 0.8 };
  for (const [path, there] of [["/", true], ["/coins", true], ["/sign-in", true], ["/account", false], [`/sprite/${RUN}`, false], ["/sign-in/link", false]] as const)
    expect(sentOf("$pageleave", { ...scrolled, $prev_pageview_pathname: path })).toEqual({ ...(there && scrolled), $prev_pageview_pathname: cleanAddress(path) });
});

test("web vitals are four numbers, without the part of the page they are of", () => {
  const values = { $web_vitals_LCP_value: 1200, $web_vitals_FCP_value: 800, $web_vitals_CLS_value: 0.01, $web_vitals_INP_value: 40 };
  expect(sentOf("$web_vitals", { ...values, $web_vitals_LCP_event: { attribution: { url: PHOTO, target: `img[alt="${EMAIL}"]` } } })).toEqual(values);
});

test.each([
  ["Cannot read properties of undefined (reading 'width')", "Cannot read properties of undefined (reading 'width')"],
  ["Failed to execute 'drawImage' on 'CanvasRenderingContext2D': The image is broken.", "Failed to execute 'drawImage' on 'CanvasRenderingContext2D': The image is broken."],
  ["Can't find variable: foo", "Can't find variable: ***"],
  ["Minified React error #418; visit https://react.dev/errors/418?args[]=Anna for more", "Minified React error #418; visit *** for more"],
  ...[
    EMAIL, "anna%40example.com", RUN, RUN.replaceAll("-", ""), TOKEN, "aShorterToken", "'aShorterToken'", "192.0.2.17", "2001:db8::1", "555 123 4567", "#1234", PHOTO, SPRITE,
    `https://site.test/sprite/${RUN}?x=1`, "/sign-in/link?token=abc", "Anna Smith", '"{"name":"Anna Smith""', "'Anna Smith", "\u2018Anna Smith\u2019", "Anna Smith.jfif", "'mary o'brien'",
  ].map((said) => [`Unexpected value ${said} in the request`, "Unexpected value *** in the request"] as [string, string]),
  [`the ${"x".repeat(9000)}`, "the ***"],
  [undefined, ""],
])("an error that says %s is sent as %s", (said, sent) => {
  expect(cleanWords(said)).toBe(sent);
});

test("a page error has its kind, its cleaned words and the places in the code, and nothing else", () => {
  const frame = { platform: "web:javascript", filename: `https://site.test/_next/static/chunks/a1.js?token=${TOKEN}`, function: "draw", lineno: 3, colno: 14, in_app: true, context_line: EMAIL };
  const $exception_list = [
    { type: "TypeError", value: `no ${EMAIL}`, mechanism: { handled: false, synthetic: false, source: EMAIL }, stacktrace: { type: "raw", frames: [frame, { ...frame, function: "Anna Smith" }, { ...frame, filename: `https://site.test/sprite/${RUN}` }, { ...frame, filename: "https://shop.example/x" }, { ...frame, filename: PHOTO }] }, module: EMAIL },
    { type: "AnnaSmithError", value: "broken" },
  ];
  const clean = { platform: "web:javascript", filename: "https://site.test/_next/static/chunks/a1.js", function: "draw", lineno: 3, colno: 14, in_app: true };
  expect(sentOf("$exception", { $exception_list, $exception_steps: [EMAIL], $exception_fingerprint: EMAIL })).toEqual({
    $exception_level: "error",
    $exception_list: [
      { type: "TypeError", value: "no ***", mechanism: { handled: false, synthetic: false }, stacktrace: { type: "raw", frames: [clean, { ...clean, function: "?" }] } },
      { type: "Error", value: "broken", mechanism: { handled: false, synthetic: false } },
    ],
  });
  expect(sentOf("$exception", {})).toBeNull();
});

test("the real library sends clicks, scroll depth and errors, those from before it came too, and no event of a click", { timeout: 20_000 }, async () => {
  vi.resetModules();
  const posts: string[] = [];
  const asked = vi.fn(async (address: string | Request, init?: RequestInit) => {
    if (String(address).includes("/relay/") && init?.body) posts.push(unzip(new Uint8Array(await new Response(init.body).arrayBuffer())));
    return Response.json({ hasFeatureFlags: false, supportedCompression: ["gzip", "gzip-js"], heatmaps: true, autocapture_opt_out: false, captureDeadClicks: true });
  });
  vi.stubGlobal("fetch", asked);
  window.fetch = asked as unknown as typeof window.fetch;
  for (const [name, value] of [["userAgent", "Mozilla/5.0 Chrome/159.0.0.0"], ["webdriver", false]]) Object.defineProperty(navigator, name as string, { configurable: true, value });
  const left: Blob[] = [];
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: (_: string, body: Blob) => left.push(body) > 0 });
  document.body.innerHTML = `<button title="${EMAIL}">${EMAIL}</button>`;
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_made_up");
  await import("@/instrumentation-client");
  window.dispatchEvent(new ErrorEvent("error", { error: new TypeError(`invalid ${EMAIL}`) }));
  await vi.waitFor(() => expect(asked.mock.calls.map(([address]) => String(address)).join()).toContain("/config"), 10_000);
  await settle();
  document.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 5, clientY: 6 }));
  window.onerror?.("", "", 0, 0, new RangeError(`missing ${RUN}`));
  window.onunhandledrejection?.({ reason: new Error(`rejected ${EMAIL}`) } as PromiseRejectionEvent);
  await settle();
  for (const leaving of ["beforeunload", "pagehide", "unload"]) window.dispatchEvent(new Event(leaving));
  for (const body of left) posts.push(unzip(new Uint8Array(await body.arrayBuffer())));
  type Sent = { event: string; properties: Record<string, unknown> & { $exception_list: { type: string; value: string; mechanism: { handled: boolean } }[] } };
  const events = posts.flatMap((post) => (JSON.parse(post) as { batch?: Sent[] }).batch ?? []);
  const of = (name: string) => events.filter(({ event }) => event === name).map(({ properties }) => properties);
  expect(of("$exception").map(({ $exception_list: [{ type, value }] }) => `${type}: ${value}`).sort()).toEqual(["Error: rejected ***", "RangeError: missing ***", "TypeError: invalid ***"]);
  expect(of("$exception").map(({ $exception_list: [{ mechanism }] }) => mechanism.handled)).toEqual([false, false, false]);
  expect(of("$$heatmap").map(({ $heatmap_data }) => $heatmap_data)).toEqual([{ "https://site.test/": [{ x: 5, y: 6, target_fixed: false, type: "click" }] }]);
  expect(of("$pageleave")[0]).toHaveProperty("$prev_pageview_max_scroll");
  expect(new Set(events.map(({ event }) => event).filter((event) => !["$snapshot", "$web_vitals"].includes(event)))).toEqual(new Set(["$pageview", "$exception", "$$heatmap", "first press", "$pageleave"]));
  for (const secret of [EMAIL, RUN]) expect(posts.join()).not.toContain(secret);
});
