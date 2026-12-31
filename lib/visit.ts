// Where a visit came from, for the events that lib/posthog.ts sends from the page and for the stages of a purchase, which the server
// sends (lib/attempts.ts). It is kept in the page's memory only, so each page load is a visit of its own. The server reads it with the same rules.

const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
/** The pages that a visit can start on. Any other is "other". */
const PAGES = ["/", "/account", "/coins", "/pricing", "/privacy", "/sign-in", "/sign-in/link", "/terms"];
/** Every sprite's page, without the id, which is all that keeps the page private. */
const SPRITE_PAGE = "/sprite/***";
const LANDINGS = [...PAGES, SPRITE_PAGE, "other"];

/** The name of a meta tag on the page of a sprite that is the visitor's own. React puts it in the head, so it is there before any script runs. */
export const OWN_PAGE = "own-sprite";

/** `referring_site` is only the other site's registered name. It is missing for a visit that no site led to. */
export type Source = { [name in (typeof UTM)[number] | "referring_site" | "landing_path"]?: string };

const LABEL = /^[a-z0-9-]{1,40}$/;
const ID = /[0-9a-f]{8}(-?[0-9a-f]{4}){3}-?[0-9a-f]{12}/; // such as a sprite's, also without its hyphens
/** The public endings of a site's name. */
const ENDINGS = [
  "com org net edu gov info biz app dev page site online xyz blog news social chat club game games art design tech cloud live fun world life today media studio video pro link wiki space zone gay lol",
  // The countries' own. Without ad, which many companies also use inside their network.
  "ac ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw",
  // Those under which names are registered, and not beside them.
  "co.uk org.uk ac.uk gov.uk com.au net.au org.au edu.au co.nz org.nz co.jp ne.jp or.jp ac.jp co.kr or.kr co.in co.id co.il co.za co.th com.br com.mx com.ar com.pe com.tr com.cn com.tw com.hk com.sg com.my com.ph com.vn com.ua com.pl",
].join(" ").split(" ");
/**
 * The part of a site's name that somebody registered, such as example.com or example.co.uk, with a public ending. What stands before it can
 * be a person, a machine or an IP address, and any other ending can be a name in somebody's own network. None of that is kept.
 * The search goes from the left, so example.co.uk isn't cut to co.uk.
 */
const SITE = new RegExp(`(?:^|\\.)([a-z0-9-]{1,50}\\.(?:${ENDINGS.join("|").replaceAll(".", "\\.")}))$`);

/** What of this can be a source. Made anew, so nothing else that a browser or a link says gets through. */
export function sourceOf(said: unknown): Source {
  const from = (said ?? {}) as Record<string, unknown>;
  const source: Source = {};
  const add = (name: keyof Source, fits: (value: string) => boolean) => {
    const value = from[name];
    if (typeof value === "string" && fits(value)) source[name] = value;
  };
  for (const name of UTM) add(name, (value) => LABEL.test(value) && !ID.test(value));
  const site = typeof from.referring_site === "string" && SITE.exec(from.referring_site)?.[1];
  if (site) source.referring_site = site;
  add("landing_path", (value) => LANDINGS.includes(value));
  return source;
}

/** Where a visitor of this site goes to sign in or to pay. The way back from there is no visit that another site led to. */
const WAYS_BACK = ["https://accounts.google.com", "https://checkout.stripe.com"];

/** Reads the source from the page as it was opened. */
export function readSource(): Source {
  const query = new URLSearchParams(location.search);
  const labels = sourceOf(Object.fromEntries(UTM.map((name) => [name, query.get(name)])));
  const from = /^https?:/.test(document.referrer) && URL.canParse(document.referrer) ? new URL(document.referrer) : undefined;
  const inside = !!from && [location.origin, ...WAYS_BACK].includes(from.origin);
  const landing_path = location.pathname.startsWith("/sprite/") ? SPRITE_PAGE : PAGES.includes(location.pathname) ? location.pathname : "other";
  // Somebody passed the page's address on. The sprite's maker isn't such a visitor, nor is anybody who only loads the page anew.
  const [opened] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  const shared = landing_path === SPRITE_PAGE && !Object.keys(labels).length && !inside && !document.querySelector(`meta[name=${OWN_PAGE}]`) && opened?.type === "navigate";
  return sourceOf({ ...(shared ? { utm_source: "share", utm_medium: "product", utm_content: "link" } : labels), landing_path, referring_site: inside ? undefined : from?.hostname });
}

let source: Source | undefined;
/** Nothing when the site has no key. */
export const visitSource = () => source;

/** What is on the screen where the address doesn't say it. */
export type Screen =
  | "start" | "photo" | "checking" | "warned" | "drawing" | "finished" | "problem" | "packs" | "packs dialog" | "waiting for coins" // the home page and a sprite's own
  | "packs page" | "coins added" | "prices"
  | "sign-in" | "sign-in email" | "sign-in link sent";
/** What a visitor changes on the finished picture. */
export type Edit = "shape" | "scene" | "color" | "move" | "size" | "flip" | "outline" | "shadow" | "buddy" | "reset";
type By = "email" | "google";

/** What the page itself reports, with what each event says. docs/analytics.md lists them. No value is ever a visitor's own words. */
type Steps = {
  /** `seconds` is on "finished" only: from the choice of the photo. */
  "screen seen": { screen: Screen; seconds?: number };
  /** `seconds` from the start of the page load. */
  "first press": { seconds: number };
  "photo chooser opened": object;
  "photo chosen": object;
  "photo checked": { outcome: "passed" | "warned" | "refused" };
  "make pressed": { leads_to: "drawing" | "packs" | "nothing" };
  "sprite made": object;
  "sprite edited": { edit: Edit };
  "sprite saved": { file: "png" | "vector" };
  "share sheet opened": object;
  "sprite shared": object;
  "make another pressed": object;
  "sign-in asked": { by: By };
  "sign-in finished": { by: By };
};
export type VisitEvent = keyof Steps;
type About<E extends VisitEvent> = object extends Steps[E] ? [] : [Steps[E]];
type Send = (event: VisitEvent, about: object | undefined, at: Date) => void;

/** How many events wait for lib/posthog.ts at most, which may never come. */
const MOST = 200;
let send: Send = () => {};
let waiting: Parameters<Send>[] = [];
/** lib/posthog.ts says here how to send one, once it has started. What happened before goes first, with its own time. */
export function sendWith(way: Send): void {
  send = way;
  for (const one of waiting.splice(0)) send(...one);
}
/** Without the site's key it does nothing. The press that it tells of goes on whatever PostHog does. */
export function tellVisit<E extends VisitEvent>(event: E, ...[about]: About<E>): void {
  try {
    send(event, about, new Date());
  } catch {}
}

/** To a tenth. */
const inSeconds = (milliseconds: number) => Math.round(milliseconds / 100) / 10;

let chosenAt: number | undefined;
export function tellChosen(): void {
  chosenAt = performance.now();
  tellVisit("photo chosen");
}
const edits = new Set<Edit>();
/** The finished sprite is on the screen. `photo` says that it is of the photo chosen here, which a sprite's own page never has. The seconds are missing when that was before this page load, as after paying. */
export function tellFinished(photo: boolean): void {
  edits.clear();
  tellVisit("screen seen", { screen: "finished", ...(photo && chosenAt !== undefined && { seconds: inSeconds(performance.now() - chosenAt) }) });
}
/** Each kind of change counts once for a finished sprite, or a slider would tell at every step. */
export function edited(edit: Edit): void {
  if (edits.has(edit)) return;
  edits.add(edit);
  tellVisit("sprite edited", { edit });
}

/** In the address that Google's page leads back to, because this page's memory is gone by then. */
const SIGNED_IN = "signed-in";
let signingIn: By | undefined;
/** The address to come back to from Google, with that word in it. */
export function backFromGoogle(next: string): string {
  if (!source) return next; // nobody would take the word out again
  const url = new URL(next, location.origin);
  url.searchParams.set(SIGNED_IN, "google");
  return url.pathname + url.search + url.hash;
}
/** The link of the email was pressed. Only a page with a member on it tells that it worked. */
export const signsIn = (by: By) => void (signingIn = by);
/** A member is here. */
export function memberHere(): void {
  if (signingIn) tellVisit("sign-in finished", { by: signingIn });
  signingIn = undefined;
}

/** Takes the word out of the address, before the page reads that. */
function readWord() {
  const url = new URL(location.href);
  if (!url.searchParams.has(SIGNED_IN)) return;
  if (url.searchParams.get(SIGNED_IN) === "google") signsIn("google");
  url.searchParams.delete(SIGNED_IN);
  history.replaceState(history.state, "", url);
}

/** A press on anything that can be pressed, or a dropped file. */
function firstPress(event: Event) {
  if (event.type === "click" && !(event.target instanceof Element && event.target.closest("a, button, input, label, summary, canvas[role=img]"))) return;
  for (const kind of ["click", "drop"]) removeEventListener(kind, firstPress, true);
  tellVisit("first press", { seconds: inSeconds(performance.now()) });
}

/** instrumentation-client.ts calls this before the page starts, because the page changes its own address. Only when the site has a key. */
export function startVisit(): void {
  send = (...one) => void (waiting.length < MOST && waiting.push(one));
  waiting = [];
  readWord();
  source = readSource();
  for (const kind of ["click", "drop"]) addEventListener(kind, firstPress, true);
}
