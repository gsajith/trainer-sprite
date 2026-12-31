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
const EVENTS = new Map<string, string[]>(Object.entries({ $pageview: [], $pageleave: [], ...OWN }));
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
  const own = EVENTS.get(event.event);
  if (!own) return null;
  const kept = Object.fromEntries(Object.entries(event.properties).filter(([name]) => FIELDS.has(name) || own.includes(name)));
  return { uuid: event.uuid, event: event.event, timestamp: timeOf(event), properties: { ...(cleanProperties(kept) as typeof event.properties), ...visitProperties(), $geoip_disable } };
}

/** Autocapture, heatmaps, surveys and the like aren't in the build that `startPostHog` loads, so PostHog's own settings can't turn them on either. */
export const settings = {
  api_host: RELAY,
  ui_host: "https://us.posthog.com",
  defaults: "2026-08-30",
  persistence: "memory",
  person_profiles: "never",
  capture_pageview: "history_change", // also when the page changes its own address
  capture_pageleave: true,
  capture_performance: false,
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

export async function startPostHog(key: string) {
  // Refused its trial, PostHog does without localStorage. So nothing of it is ever written there.
  const write = Storage.prototype.setItem;
  Storage.prototype.setItem = function (name, value) {
    if (name === TRIAL) throw new Error("not for PostHog");
    write.call(this, name, value);
  };
  try {
    const [{ default: posthog }, { AnalyticsExtensions, SessionReplayExtensions }] = await Promise.all([
      import("posthog-js/dist/module.slim.no-external"),
      import("posthog-js/dist/extension-bundles"),
      import("posthog-js/dist/posthog-recorder"),
      findCountry().catch(() => {}),
    ]);
    posthog.init(key, { ...settings, extensionClasses: { ...SessionReplayExtensions, historyAutocapture: AnalyticsExtensions.historyAutocapture } });
    readWith(() => posthog.get_session_id());
    sendWith((event, about, timestamp) => void posthog.capture(event, about, { timestamp }));
  } finally {
    Storage.prototype.setItem = write;
  }
}
