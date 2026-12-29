import { PGlite } from "@electric-sql/pglite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, expect, test, vi } from "vitest";
import { SCHEMA } from "@/lib/test-schema";
import PrivacyPage from "./privacy/page";
import { SpriteScreen } from "./sprite-screen";

vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

// The sentences of /privacy that cover something. A new column or service gets one here, and a rewrite of the page keeps them true.
const PHOTO = "The outside services that check the photo and help make the sprite also receive it, and may keep their own copy for some time.";
const WAITS = "If you buy coins with a photo chosen, the photo waits in your browser until you’re back from paying."; // lib/kept-photo.ts
const SPRITE = "We keep it for 30 days and then delete it.";
const SAME_PHOTO = "With it we keep a code that recognizes the same photo file but can’t show the photo.";
const DRAWING = "It says things like when it was made and what it cost us, and it stays after the sprite is deleted.";
const ACCOUNT = "We keep your email address, your sign-in, and which sprites and purchases are yours.";
const FROM_GOOGLE = "If you sign in with Google, we don’t keep your name or picture.";
const UNUSED_EMAIL = "If you ask for a sign-in email and don’t use it, we delete your address within a few days.";
const ABUSE = "To count free sprites and limit misuse, we keep a scrambled form of your IP address, and of your email address if you sign in by email, for up to 90 days.";
const BROWSER = "For the same time, we remember that your browser has had its free sprite.";
const PHOTO_COUNT = "We also count, for a day, how many photos it sends.";
const COOKIES = "We use cookies to remember which sprites and coins are yours, whether you’ve had your free sprite, that you are signed in, and that you have access to the site.";

const GUEST_ADDRESS = "We delete the address once you sign in with it, use up the coins or get a refund.";
const GUEST_BROWSER = "We keep the email address you paid with, so that you can move the coins to an account, and a code that recognizes your browser.";
const STAGE = "To see where buying goes wrong, we note each step from running out of coins to paying, making a sprite right after, and signing in."; // lib/attempts.ts
const STAGE_DETAILS = "A note says which pack it was, whether you were signed in and whether you had chosen a photo.";
const NOBODY = "It has no photo, email address or name in it."; // lib/attempts.test.ts holds this
const ATTEMPT = "A random number connects the steps of one purchase. We don’t use a cookie or the code for your browser for this.";
const STAGES_STAY = "These notes stay.";
const PAYMENT = "The basic record of each drawing stays, and so does a payment code for each purchase, so that no payment counts twice.";

/** Why a column needs no sentence. */
const EMPTY = null; // always empty, as db/auth.sql says
const NOT_PERSONAL = null; // about the site, not about anybody

const COLUMNS: Record<string, Record<string, string | null>> = {
  members: { id: ACCOUNT, name: FROM_GOOGLE, email: ACCOUNT, emailVerified: ACCOUNT, image: FROM_GOOGLE, createdAt: ACCOUNT, updatedAt: ACCOUNT },
  sessions: { id: ACCOUNT, expiresAt: ACCOUNT, token: COOKIES, createdAt: ACCOUNT, updatedAt: ACCOUNT, ipAddress: EMPTY, userAgent: EMPTY, userId: ACCOUNT },
  accounts: {
    id: ACCOUNT, accountId: ACCOUNT, providerId: ACCOUNT, userId: ACCOUNT, scope: ACCOUNT, createdAt: ACCOUNT, updatedAt: ACCOUNT,
    accessToken: EMPTY, refreshToken: EMPTY, idToken: EMPTY, accessTokenExpiresAt: EMPTY, refreshTokenExpiresAt: EMPTY, password: EMPTY,
  },
  verifications: { id: UNUSED_EMAIL, identifier: UNUSED_EMAIL, value: UNUSED_EMAIL, expiresAt: UNUSED_EMAIL, createdAt: UNUSED_EMAIL, updatedAt: UNUSED_EMAIL },
  credit_purchases: { checkout_session: PAYMENT, member_id: ACCOUNT, browser: GUEST_BROWSER, email: GUEST_ADDRESS, credits: ACCOUNT, bought: ACCOUNT, refunded: ACCOUNT },
  checkout_events: { attempt: ATTEMPT, stage: STAGE, detail: STAGE, photo: STAGE_DETAILS, pack: STAGE_DETAILS, guest: STAGE_DETAILS, at: STAGES_STAY },
  sprite_runs: {
    id: DRAWING, kind: DRAWING, started: DRAWING, cost: DRAWING, problem: DRAWING,
    visitor: COOKIES, sprite: SPRITE, scaled: SPRITE, fingerprint: SAME_PHOTO,
    free_for: ABUSE, free_slot: ABUSE, free_browser: BROWSER, credit_from: ACCOUNT, credit_slot: ACCOUNT, made_by: ACCOUNT,
  },
  match_limits: { key: ABUSE, since: ABUSE, used: PHOTO_COUNT },
  free_spend: { day: NOT_PERSONAL, usd: NOT_PERSONAL },
  reference_sprites: { id: NOT_PERSONAL, png: NOT_PERSONAL, kept: NOT_PERSONAL, enlarged: NOT_PERSONAL },
  drawing_pictures: { name: NOT_PERSONAL, png: NOT_PERSONAL },
};

/** Everyone outside who receives data. Nothing finds a new one, so add it here with its sentence. */
const SERVICES = {
  "AI gateway": PHOTO,
  TypeSafe: PHOTO,
  OpenAI: PHOTO,
  Resend: "Our email provider delivers sign-in emails and the messages you send to support.",
  Stripe: "From us it receives your email address and an account ID if you’re signed in, or a code for your browser if you aren’t, and the random number of your purchase.",
  Google: "If you sign in with Google, Google knows that you signed in here.",
  hosting: "Our hosting provider handles every visit, so its logs can include your IP address, your browser and the pages you open.",
  database: "Our database provider stores your sprites, account and purchase records.",
  // lib/posthog.test.ts holds the rest of what the page says about it.
  PostHog: "Our analytics provider records visits to our pages, so we can see what works and what does not: what is on the page, and where you click and scroll. Photos and sprites are left out, and what you type is hidden. It stores nothing in your browser.",
  // lib/attempts.test.ts holds what is in them.
  "PostHog, the stages of buying": "These notes stay. Our analytics provider gets them too, and they can lead to the recording of that visit.",
};

const readable = (html: string) =>
  html
    .replace(/<\/(p|li|h2|summary)>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;/g, "’")
    .replace(/\s+/g, " ");
const text = readable(renderToStaticMarkup(createElement(PrivacyPage)));
const screen = createElement(SpriteScreen, { pairs: [], state: { step: "ready" }, usesCredit: false, forSale: true, onPhoto: () => {}, onNew: () => {}, onMake: () => {} });
const homeText = readable(renderToStaticMarkup(screen).match(/<details>.*?<\/details>/)![0]);

// "How photos are handled" on the home page is short. Each column of a drawing has its sentence there, or is left out on purpose.
const HOME_SPRITE = "We keep the sprite for 30 days, and a scrambled form of your IP address for up to 90 days to count free sprites.";
const HOME_DRAWING = "A basic record of each drawing stays.";
const LEFT_OUT = null;

const HOME: Record<string, string | null> = {
  id: HOME_DRAWING, kind: HOME_DRAWING, started: HOME_DRAWING, cost: HOME_DRAWING, problem: HOME_DRAWING,
  sprite: HOME_SPRITE, scaled: HOME_SPRITE, free_for: HOME_SPRITE, free_slot: HOME_SPRITE,
  free_browser: LEFT_OUT, visitor: LEFT_OUT, fingerprint: LEFT_OUT, credit_from: LEFT_OUT, credit_slot: LEFT_OUT, made_by: LEFT_OUT,
};

let schemaColumns: string[];

beforeAll(async () => {
  const db = new PGlite();
  await db.exec(SCHEMA);
  const { rows } = await db.query<{ column: string }>("select table_name || '.' || column_name as column from information_schema.columns where table_schema = 'public'");
  schemaColumns = rows.map((row) => row.column).sort();
});

test("every column of the database has an entry", () => {
  const listed = Object.entries(COLUMNS).flatMap(([table, columns]) => Object.keys(columns).map((column) => `${table}.${column}`));
  expect(schemaColumns).toEqual(listed.sort());
});

test("every column of a drawing has an entry for the home page's text", () => {
  const columns = schemaColumns.filter((column) => column.startsWith("sprite_runs."));
  expect(columns).toEqual(Object.keys(HOME).map((column) => `sprite_runs.${column}`).sort());
});

test("every sentence that covers data is still on the page", () => {
  const sentences = [...Object.values(COLUMNS).flatMap((columns) => Object.values(columns)), ...Object.values(SERVICES), WAITS, NOBODY];
  for (const sentence of new Set(sentences)) if (sentence !== null) expect(text).toContain(sentence);
  for (const sentence of new Set(Object.values(HOME))) if (sentence !== null) expect(homeText).toContain(sentence);
});
