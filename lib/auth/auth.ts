// Sign-in by an emailed link or with Google, through Better Auth. Its tables are in db/auth.sql.
import { Pool } from "@neondatabase/serverless";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getIP, getSessionFromCtx } from "better-auth/api";
import { magicLink } from "better-auth/plugins/magic-link";
import { after } from "next/server";
import { canEmail, sendSignInEmail } from "./email";
import { safeNext } from "./safe-next";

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

const create = () =>
  // BETTER_AUTH_SECRET and BETTER_AUTH_URL come from the environment.
  betterAuth({
    database: connect(),
    user: { modelName: "members" },
    // Signed in for 30 days from the link, however often they visit: a page can't renew a cookie while it renders.
    session: { modelName: "sessions", expiresIn: 60 * 60 * 24 * 30, disableSessionRefresh: true },
    // An emailed link proves the address, and so does Google when it says it checked it, so both lead to one account.
    account: { modelName: "accounts", updateAccountOnSignIn: false },
    verification: { modelName: "verifications" },
    socialProviders: hasGoogle()
      ? { google: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET! } }
      : {},
    // What Better Auth would keep and we have no use for.
    databaseHooks: {
      user: { create: { before: async (user) => ({ data: { ...user, name: "", image: null } }) } },
      session: { create: { before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
      account: {
        create: {
          before: async (account) => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null },
          }),
        },
      },
    },
    disabledPaths: ["/update-user"], // it could fill the name and picture in again
    advanced: { disableOriginCheck: false }, // the default, except in tests, which should see the same checks
    onAPIError: { errorURL: "/sign-in?error=google" }, // for a Google sign-in too broken to know where it came from
    // Its details can hold an address, so the log gets only their kind.
    logger: { log: (level, message, ...details) => console[level](["sign-in:", message, ...details.map(kind)].join(" ").trim()) },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/magic-link/verify") return;
        // Another site's image or frame must not sign anybody in, or use up the link.
        if (!isPageLoad(ctx.headers)) throw new APIError("BAD_REQUEST", { message: "Open the sign-in link in a browser tab." });
        // Anybody can send a link to their own account, so it never replaces the account a browser is signed in to.
        if (await getSessionFromCtx(ctx)) throw ctx.redirect(`/sign-in?error=signed-in&next=${encodeURIComponent(safeNext(ctx.query?.callbackURL))}`);
      }),
    },
    plugins: [
      magicLink({
        storeToken: "hashed",
        sendMagicLink: ({ email, url }, ctx) => {
          const visitor = (ctx?.headers && getIP(ctx.headers, ctx.context.options)) ?? "unknown";
          after(() => sendSignInEmail(email, url, visitor));
        },
      }),
    ],
  });

const kind = (detail: unknown) => (detail instanceof Error ? String((detail as { code?: unknown }).code ?? detail.name) : "");

/** Safari before 16.4 doesn't send Sec-Fetch headers, but every browser asks for a page as HTML. */
function isPageLoad(headers: Headers | undefined): boolean {
  const loadedAs = headers?.get("sec-fetch-dest");
  return loadedAs ? loadedAs === "document" : !!headers?.get("accept")?.includes("text/html");
}

let made: ReturnType<typeof create> | undefined;

/** Made on first use, so a build needs no settings. */
export const auth = () => (made ??= create());

/** The signed-in member's email, or null for a guest. Without an answer from the database everybody is a guest. */
export async function memberEmail(headers: Headers): Promise<string | null> {
  if (!canSignIn()) return null;
  try {
    return (await auth().api.getSession({ headers }))?.user.email ?? null;
  } catch {
    console.error("sign-in: no answer from the database");
    return null;
  }
}
