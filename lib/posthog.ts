// PostHog in the browser: it records how a page is used, for Gautham to watch, and counts visits and where they came from. instrumentation-client.ts loads this file only when the site has a key.
// It keeps its ids in the page's memory, so it writes no cookie and nothing to the browser's storage, and every page load counts as a new visitor.
// The rest of this file is about what must never leave the browser: a photo, a sprite, an email address, a sign-in token, the address of a sprite's page.
import type { CaptureResult, PostHogConfig } from "posthog-js/dist/module.slim.no-external";
import { readWith } from "./recording";
import { sendWith, type VisitEvent, visitSource } from "./visit";

/** Where app/relay answers. Not named after what it does, because ad blockers look for that. */
export const RELAY = "/relay";

const EMAIL = /[^\s@"<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g;

/** Any text, without email addresses. */
const cleanText = (text: string) => text.replace(EMAIL, "***");

const ID = /[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;
/** What a recording holds of a page's text, also without the ids of sprites. An event's own fields keep theirs: PostHog needs the recording's. */
const cleanPage = (text: string) => cleanText(text).replace(ID, "***");

/** An address without what it can carry: the query of a sign-in link, the id of a sprite's page, which is all that keeps the page private, and any path on another site, such as Stripe's checkout. */
export function cleanAddress(address: string): string {
  if (!URL.canParse(address, location.href)) return "";
  const url = new URL(address, location.href);
  if (!/^https?:$/.test(url.protocol)) return ""; // the photo and the sprite are blob: and data: addresses
  if (url.origin !== location.origin) return url.origin;
  // No address of this site has a % in it, so one that does was typed by hand and can hide an id.
  const path = url.pathname.includes("%") ? "/***" : cleanPage(url.pathname).replace(/^\/sprite\/.+/, "/sprite/***");
  return address.startsWith("/") ? path : url.origin + path;
}

/** Attributes that hold an address. */
const ADDRESSES = new Set(["href", "src", "action", "formaction", "poster"]);

function cleanAttribute(name: string, value: string): string {
  if (ADDRESSES.has(name)) return cleanAddress(value);
  if (name === "value" || name === "srcset" || /(?:data|blob):/i.test(value)) return "";
  return cleanPage(value);
}

/**
 * Every picture is left out of a recording, not only the photo and the sprite, so that a new place for either is left out too. A blank box of the same size takes its place.
 * `maskAllInputs` leaves a file input as it is, with the photo's file name. A hidden one is masked by it, and left out as well because it can hold the sign-in token.
 */
export const recording = {
  blockSelector: "img, picture, canvas, video, svg image, input[type=file], input[type=hidden]",
  maskAllInputs: true,
  maskTextSelector: "*",
  maskTextFn: cleanPage,
  maskAttributeFn: cleanAttribute,
  captureCanvas: { recordCanvas: false },
  // A visitor who leaves within 5 seconds of the first click, or without one, leaves before anything was sent, and a browser accepts
  // 64 KB at most from a page that closes. PostHog zips each upload anyway. Zipped twice, the first one was 73 KB. Now it is 58 KB, nearly all of it this site's CSS.
  compress_events: false,
  recordHeaders: false,
  recordBody: false,
  // Also cleans the page's own address in a recording.
  maskCapturedNetworkRequestFn: (request) => ({ ...request, name: cleanAddress(request.name ?? "") }),
} satisfies PostHogConfig["session_recording"];

/** An event's own fields. What a recording holds is one of them, a list, and is clean by then. */
function cleanProperties(properties: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(properties).map(([name, value]) => [name, typeof value !== "string" ? value : /^(https?:|\/)/.test(value) ? cleanAddress(value) : cleanText(value)]),
  );
}

/** The pages with heatmaps and scroll depth. PostHog's free plan takes three. */
const WATCHED = ["/", "/coins", "/sign-in"];
/** PostHog also notes where the mouse rests. The privacy page doesn't say so, and that is left out. */
const CLICKS = ["click", "rageclick", "deadclick"];
type Point = { x: number; y: number; target_fixed: boolean; type: string };

/** Where was clicked, by the page's address. Nothing when no click was on one of those pages. */
function cleanHeatmap(pages: Record<string, Point[]>) {
  const kept: Record<string, Point[]> = {};
  for (const [address, points] of Object.entries(pages)) {
    const page = cleanAddress(address);
    if (!WATCHED.some((path) => page === location.origin + path)) continue;
    const clicks = points.filter(({ type }) => CLICKS.includes(type)).map(({ x, y, target_fixed, type }) => ({ x: Math.round(x), y: Math.round(y), target_fixed, type }));
    if (clicks.length) kept[page] = [...(kept[page] ?? []), ...clicks]; // two addresses can differ in their query only
  }
  return Object.keys(kept).length ? { $heatmap_data: kept } : null;
}

/** The words that browsers, React and this site make errors of. */
const KNOWN = new Set(
  (
    "a abort aborted access add after all allowed already an and another any argument arguments array as assign assignment async at attempt attempted available " +
    "bad be because been before bigint body boolean broken browser but by call called can can't cancelled cannot canvas child circular class client close closed code component connection " +
    "constant constructor content context convert could couldn't create cross-origin data database decode decoded defined delete denied destructure detached did document does doesn't due during " +
    "element empty end error errors evaluating exceeded execute expected expression extensible fail failed fetch file find for found from function get getting given has have hook hydration " +
    "identifier image import in index initialization initialize initialized input insecure instance instanceof insert interrupted into invalid is it iterable iterate iterator its json " +
    "large length limit load loaded loading loop maximum memory method minified missing module more must name network new next no node non-iterable non-object not null number " +
    "object of on only open operation operator or origin out parameter parent parse permission play position prevented private promise properties property prototype provided " +
    "quota range react read read-only reading readonly receiver recursion redeclaration reference rejected rejection removed render rendered request required resource response result return " +
    "same script security server set setting source stack start state storage string strict such supported suspended symbol syntax target that the this threw timed timeout to token too type " +
    "unable undefined unexpected unknown unsupported unterminated update url use used user valid value values variable visit was when while window with without worker write " +
    "addeventlistener appendchild arraybuffer blob canvasrenderingcontext2d childnodes classlist clipboard createimagebitmap createobjecturl drawimage filereader foreach getattribute getcontext getimagedata " +
    "getitem htmlcanvaselement htmlimageelement height imagebitmap indexeddb insertbefore join localstorage map navigator queryselector removechild replace replacestate requestanimationframe resizeobserver " +
    "sessionstorage setitem share size slice split style textcontent then toblob todataurl width"
  ).split(" "),
);

/**
 * The words of an error, each only when it is a known one. An error can quote anything, such as what a visitor typed, a file's name, an address
 * or a token, and no rule finds all of that. The number of a React error stays.
 */
export function cleanWords(words: unknown): string {
  if (typeof words !== "string") return "";
  const ofReact = words.startsWith("Minified React error #");
  return words
    .slice(0, 500)
    .replace(/\S+/g, (word) => {
      const bare = word.replace(/^[("'`[{]+|[)"'`\]},.;:!?]+$/g, "");
      return KNOWN.has(bare.toLowerCase()) || (ofReact && /^#\d{1,4}$/.test(bare)) ? word : "***";
    })
    .replace(/\*{3}(?:\s+\*{3})+/g, "***");
}

type Frame = { filename?: unknown; function?: unknown; lineno?: unknown; colno?: unknown; in_app?: unknown };
type PageError = { type?: unknown; value?: unknown; mechanism?: { synthetic?: unknown }; stacktrace?: { frames?: Frame[] } };
/** What an error can be. Any other is "Error". */
const KINDS = new Set(
  (
    "Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError UnhandledRejection ChunkLoadError DOMException AbortError ConstraintError DataCloneError DataError EncodingError " +
    "HierarchyRequestError IndexSizeError InvalidAccessError InvalidCharacterError InvalidModificationError InvalidNodeTypeError InvalidStateError NamespaceError NetworkError NoModificationAllowedError NotAllowedError " +
    "NotFoundError NotReadableError NotSupportedError OperationError QuotaExceededError ReadOnlyError SecurityError TimeoutError TransactionInactiveError UnknownError VersionError WrongDocumentError"
  ).split(" "),
);
/** Whether a place in the code is in a script that this site's build made. PostHog finds the places by reading the whole error, its words too, so any other can be something quoted. */
const ofBuild = ({ filename }: Frame) => typeof filename === "string" && filename.startsWith(`${location.origin}/_next/static/`);
const numberOf = (value: unknown) => (typeof value === "number" ? value : undefined);

/** An error made anew from what is known of it, so that nothing else PostHog adds gets through: its kind, its words and the places in the code. */
const cleanError = ({ type, value, mechanism, stacktrace }: PageError) => ({
  type: typeof type === "string" && KINDS.has(type) ? type : "Error",
  value: cleanWords(value),
  mechanism: { handled: false, synthetic: mechanism?.synthetic === true }, // only what no code caught comes here, and PostHog says otherwise of an early one
  ...(stacktrace?.frames && {
    stacktrace: {
      type: "raw",
      frames: stacktrace.frames.filter(ofBuild).map((frame) => ({
        platform: "web:javascript",
        filename: cleanAddress(String(frame.filename)),
        function: typeof frame.function === "string" && /^[\w$.<>]{1,40}$/.test(frame.function) ? frame.function : "?",
        lineno: numberOf(frame.lineno),
        colno: numberOf(frame.colno),
        in_app: frame.in_app === true,
      })),
    },
  }),
});

const VITALS = ["LCP", "FCP", "CLS", "INP"].map((name) => `$web_vitals_${name}_value`);
const SCROLLED = ["$prev_pageview_max_scroll", "$prev_pageview_max_scroll_percentage", "$prev_pageview_max_content_percentage"];

/** The fields that only this event has, for the events whose fields hold more than a word or a number. Null when nothing of it may go. */
function ownFields({ event, properties }: CaptureResult): Record<string, unknown> | null {
  if (event === "$$heatmap") return cleanHeatmap(properties.$heatmap_data ?? {});
  if (event === "$exception") return properties.$exception_list?.length ? { $exception_list: properties.$exception_list.slice(0, 5).map(cleanError), $exception_level: "error" } : null;
  return {};
}

/** The events that leave the page, besides recordings, each with the fields of its own (lib/visit.ts). */
const OWN: Record<VisitEvent, string[]> = {
  "screen seen": ["screen", "seconds"],
  "first press": ["seconds"],
  "photo chooser opened": [],
  "photo chosen": [],
  "photo checked": ["outcome"],
  "make pressed": ["leads_to"],
  "sprite made": [],
  "sprite edited": ["edit"],
  "sprite saved": ["file"],
  "share sheet opened": [],
  "sprite shared": [],
  "make another pressed": [],
  "sign-in asked": ["by"],
  "sign-in finished": ["by"],
};
const EVENTS = new Map<string, string[]>(Object.entries({ $pageview: SCROLLED, $pageleave: SCROLLED, $$heatmap: [], $exception: [], $web_vitals: VITALS, ...OWN }));
/** Which of PostHog's own fields they keep. It adds many more, such as the query of the address and the browser's full name. */
const FIELDS = new Set([
  "token", "distinct_id", "$session_id", "$window_id", "$pageview_id", "$insert_id", "$time", "$lib", "$lib_version", "$process_person_profile",
  "$current_url", "$pathname", "$prev_pageview_id", "$prev_pageview_pathname", "$prev_pageview_duration",
  "$device_type", "$browser", "$os", "$viewport_width", "$viewport_height",
]);

/** Whether another app shows the page in a browser of its own. Android names it. On an iPhone or iPad it lacks the name that every real browser has there, as does the site itself when it was put on the home screen. */
export const inApp = ({ userAgent, standalone }: { userAgent: string; standalone?: boolean }) =>
  /; wv\)/.test(userAgent) || (/iPhone|iPad|iPod/.test(userAgent) && !userAgent.includes("Safari/") && !standalone);

let country: string | undefined;
/** The visitor's country as the host knows it. It is asked for before PostHog starts, so that the first event has it, and only for as long as PostHog's own files may take. */
async function findCountry() {
  const answer = await fetch(`${RELAY}/country`, { signal: AbortSignal.timeout(1000) });
  if (answer.ok) country = ((await answer.json()) as { country?: string }).country;
}

/** Which commit the page was built from, to compare the numbers before and after a change. Only on the host (next.config.ts). */
const version = process.env.NEXT_PUBLIC_PAGE_VERSION;

/** What every event of a visit has, so that none has to be joined to its first. */
const visitProperties = () => ({
  ...visitSource(),
  ...(version && { version }),
  ...(country && { country }),
  language: navigator.language.slice(0, 2).toLowerCase(),
  in_app: inApp(navigator),
});

let landed = false;
/** The first page view counts from the page load and not from when PostHog was there, or a quick visitor's first press would come before it. */
function timeOf({ event, timestamp }: CaptureResult) {
  if (event !== "$pageview" || landed) return timestamp;
  landed = true;
  return new Date(performance.timeOrigin);
}

/** What is sent of an event, or nothing. */
export function cleanEvent(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null;
  const $geoip_disable = true; // the relay hides the visitor's address, so a place would be the server's
  if (event.event === "$snapshot") return { ...event, properties: { ...cleanProperties(event.properties), $geoip_disable } };
  let own = EVENTS.get(event.event);
  const fields = own && ownFields(event);
  if (!own || !fields) return null;
  if (own === SCROLLED && !WATCHED.includes(event.properties.$prev_pageview_pathname)) own = [];
  const kept = Object.fromEntries(Object.entries(event.properties).filter(([name]) => FIELDS.has(name) || own.includes(name)));
  return { uuid: event.uuid, event: event.event, timestamp: timeOf(event), properties: { ...(cleanProperties(kept) as typeof event.properties), ...fields, ...visitProperties(), $geoip_disable } };
}

/**
 * Click capture, surveys and the like aren't in the build that `startPostHog` loads, so PostHog's own settings can't turn them on either.
 * The project's settings turn recordings and heatmaps on. Page errors and web vitals are on here.
 */
export const settings = {
  api_host: RELAY,
  ui_host: "https://us.posthog.com",
  defaults: "2026-08-30",
  persistence: "memory",
  person_profiles: "never",
  capture_pageview: "history_change", // also when the page changes its own address
  capture_pageleave: true,
  capture_performance: { network_timing: false, web_vitals: true, web_vitals_attribution: false }, // the last would name parts of the page
  capture_exceptions: { capture_unhandled_errors: true, capture_unhandled_rejections: true, capture_console_errors: false },
  advanced_disable_feature_flags: true,
  advanced_disable_feature_flags_on_first_load: true,
  enable_recording_console_log: false,
  disable_external_dependency_loading: true, // no script of theirs is fetched to run on this site's pages
  mask_personal_data_properties: true, // the ids of ad clicks
  session_recording: recording,
  // Next.js answers an address that ends in a slash with a redirect, which would send each recording twice.
  rewriteRequestPath: (url) => {
    url.pathname = url.pathname.replace(/\/$/, "");
    return url;
  },
  before_send: cleanEvent,
} satisfies Partial<PostHogConfig>;

/** The entry with which PostHog tries out localStorage, even with its ids in memory. It takes it away again at once. */
const TRIAL = "__mplssupport__";

/** `early` gives the errors from before PostHog was there, and ends their being kept. */
export async function startPostHog(key: string, early: () => unknown[] = () => []) {
  // Refused its trial, PostHog does without localStorage. So nothing of it is ever written there.
  const write = Storage.prototype.setItem;
  Storage.prototype.setItem = function (name, value) {
    if (name === TRIAL) throw new Error("not for PostHog");
    write.call(this, name, value);
  };
  try {
    const [{ default: posthog }, { AnalyticsExtensions, ErrorTrackingExtensions, SessionReplayExtensions }] = await Promise.all([
      import("posthog-js/dist/module.slim.no-external"),
      import("posthog-js/dist/extension-bundles"),
      import("posthog-js/dist/posthog-recorder"),
      import("posthog-js/dist/dead-clicks-autocapture"), // for heatmaps
      import("posthog-js/dist/web-vitals"),
      findCountry().catch(() => {}),
    ]);
    const { historyAutocapture, heatmaps, webVitalsAutocapture } = AnalyticsExtensions;
    posthog.init(key, { ...settings, extensionClasses: { ...SessionReplayExtensions, ...ErrorTrackingExtensions, historyAutocapture, heatmaps, webVitalsAutocapture } });
    for (const error of early()) posthog.captureException(error);
    readWith(() => posthog.get_session_id());
    sendWith((event, about, timestamp) => void posthog.capture(event, about, { timestamp }));
  } finally {
    Storage.prototype.setItem = write;
  }
}
