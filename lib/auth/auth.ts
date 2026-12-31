// Sign-in by an emailed link or with Google, through Better Auth. Its tables are in db/auth.sql.
import { createHash } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getIP, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins/magic-link";
import { after } from "next/server";
import { browserKey, VISITOR_COOKIE } from "@/lib/access";
import { noteSignIn } from "@/lib/attempts";
import { claimPacks } from "@/lib/credits";
import { claimSprites } from "@/lib/runs";
import { canEmail, sendSignInEmail } from "./email";
import { safeNext } from "./safe-next";

// What the site's own pages send. Better Auth takes more, and stores some of it whatever its size.
const FIELDS = ["email", "provider", "callbackURL", "errorCallbackURL"];

/** False while the server lacks a setting. The site then works without sign-in. */
export const canSignIn = () =>
  !!process.env.DATABASE_URL && !!process.env.BETTER_AUTH_SECRET && !!process.env.BETTER_AUTH_URL && canEmail();

export const hasGoogle = () => !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET;

function connect() {
  // Better Auth needs transactions, which Neon's plain HTTP queries can't do. A connection doesn't outlive
  // the pause between two requests to a Vercel function, so each is used once.
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, maxUses: 1 });
  pool.on("error", () => console.error("sign-in: a database connection broke")); // without this, it ends the server
  return pool;
}

const LINK = "/magic-link/verify";

/** Gives the member what this browser made as a guest. The sign-in goes on without it. */
async function takeOver(member: string, browser?: string | null) {
  try {
    if (browser) await claimSprites(member, browserKey(browser));
  } catch {
    console.error("sprites made as a guest not moved: no answer from the database");
  }
}

/** Which browser asked for this one link. Another link of the same browser has another, and it isn't the key that its sprites have. */
const askedBy = (token: string, browser: string) => browserKey(`${token}:${browser}`);

/**
 * Uses up an emailed link and signs in. `by` is the browser that asked for it, which the link says. Only there do sprites
 * move: anybody can send somebody else a link to their own account.
 */
export async function spendLink(token: string, by: string, headers: Headers, browser?: string): Promise<void> {
  const { user } = await auth().api.magicLinkVerify({ query: { token }, headers });
  if (browser && by === askedBy(token, browser)) await takeOver(user.id, browser);
}

const create = () =>
  // BETTER_AUTH_SECRET and BETTER_AUTH_URL come from the environment.
  betterAuth({
    database: connect(),
    user: { modelName: "members" },
    // Signed in for 30 days from the link, however often they visit: a page can't renew a cookie while it renders.
    session: { modelName: "sessions", expiresIn: 60 * 60 * 24 * 30, disableSessionRefresh: true },
    // An emailed link proves the address, and so does Google when it says it checked it, so both lead to one account.
    // The hooks below refuse a Google account whose address it didn't check.
    account: { modelName: "accounts", updateAccountOnSignIn: false },
    verification: { modelName: "verifications" },
    socialProviders: hasGoogle()
      ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET! } }
      : {},
    // What Better Auth would keep and we have no use for.
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!user.emailVerified) throw new APIError("FORBIDDEN", { code: "address_not_checked" });
            return { data: { ...user, name: "", image: null } };
          },
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            // The new cookie takes the place of the old one, whose session would otherwise go on without a browser.
            const old = ctx && (await getSessionFromCtx(ctx));
            if (old) await ctx.context.internalAdapter.deleteSession(old.session.token);
            await ctx?.context.adapter.deleteMany({ model: "session", where: [{ field: "expiresAt", operator: "lt", value: new Date() }] });
            return { data: { ...session, ipAddress: null, userAgent: null } };
          },
          // Every way of signing in makes a session, and only for an address that was checked. The sign-in goes on without the credits or the sprites, and the next one tries again.
          after: async ({ userId }, ctx) => {
            await claimPacks(userId).then(noteSignIn).catch(() => console.error("credits bought as a guest not moved: no answer from the database"));
            if (ctx && ctx.path !== LINK) await takeOver(userId, ctx.getCookie(VISITOR_COOKIE)); // Google leads back to the browser that left for it, and openLink sees to a link
          },
        },
      },
      account: {
        create: {
          before: async (account) => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null },
          }),
        },
      },
    },
    advanced: { disableOriginCheck: false }, // the default, except in tests, which should see the same checks
    // The address is for a Google sign-in too broken to know where it came from. Other errors go to the route, which
    // logs less of them than Better Auth would.
    onAPIError: { errorURL: "/sign-in?error=google", throw: true },
    // Its details can hold an address, so the log gets only their kind. Its message can quote the request.
    logger: {
      log: (level, message, ...details) =>
        console[level](["sign-in:", message.replace(/\s+/g, " ").slice(0, 200), ...details.map(kind)].join(" ").trim()),
    },
    hooks: {
      before: createAuthMiddleware(async ({ body }) => {
        if (Object.keys(body ?? {}).some((field) => !FIELDS.includes(field))) throw new APIError("BAD_REQUEST");
      }),
    },
    plugins: [
      magicLink({
        expiresIn: 15 * 60, // the sign-in page and the email say so too
        storeToken: { type: "custom-hasher", hash: async (token) => hashed(token) },
        sendMagicLink: ({ email, token }, ctx) => {
          const visitor = (ctx?.headers && getIP(ctx.headers, ctx.context.options)) ?? "unknown";
          const browser = ctx?.getCookie(VISITOR_COOKIE);
          const query = new URLSearchParams({ token, next: safeNext(ctx?.body?.callbackURL), ...(browser && { by: askedBy(token, browser) }) });
          after(() => sendSignInEmail(email, `${process.env.BETTER_AUTH_URL}/sign-in/link?${query}`, visitor));
        },
      }),
      nextCookies(), // lets the server action behind that page set the cookie. It has to come last
    ],
  });

const hashed = (token: string) => createHash("sha256").update(token).digest("hex");

/** What may be logged of an error: its message can hold an address. */
const kind = (error: unknown) => (error instanceof Error ? String((error as { code?: unknown }).code ?? error.name) : "");

/** For what Better Auth throws. Next.js would log all of it. */
export const logFailure = (error: unknown) => console.error(`sign-in failed: ${kind(error)}`);

let made: ReturnType<typeof create> | undefined;

/** Made on first use, so a build needs no settings. */
export const auth = () => (made ??= create());

/** The signed-in member, or null for a guest. Without an answer from the database everybody is a guest. */
export async function member(headers: Headers): Promise<{ id: string; email: string } | null> {
  if (!canSignIn()) return null;
  try {
    return (await auth().api.getSession({ headers }))?.user ?? null;
  } catch {
    console.error("sign-in: no answer from the database");
    return null;
  }
}

export const memberEmail = async (headers: Headers) => (await member(headers))?.email ?? null;

/** The address an emailed link signs in, or null once it was used or has expired. Doesn't use it up. */
export async function linkEmail(token: string): Promise<string | null> {
  const { internalAdapter } = await auth().$context;
  const link = await internalAdapter.findVerificationValue(`magic-link:${hashed(token)}`); // as the magic link plugin stores it
  return link && link.expiresAt > new Date() ? (JSON.parse(link.value) as { email: string }).email.toLowerCase() : null;
}
