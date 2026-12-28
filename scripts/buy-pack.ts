// `npm run buy-pack`: signs in as a new member on this worktree's dev server, buys one pack with Stripe's
// test card in a headless browser, and prints the balance before and after. Sandbox only. It prints no
// key, cookie, address of a page or email address, because what it prints can end up in this public repo.
//
// `npm run buy-pack -- --guest` buys without signing in, makes a sprite with one coin, then signs in with the
// address it paid with and prints what moved. It always starts its own server, with the fake generator, no
// free sprites and a made-up access code.
//
// It uses the server that .dev-url names, or starts one for this run when none answers. Either way the
// server must have no RESEND_API_KEY, so that it prints the sign-in link instead of emailing it.
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv, stripVTControlCharacters } from "node:util";
import { chromium, type Page } from "playwright-core";
import { ACCESS_COOKIE, accessToken } from "../lib/access.ts";

/** Why a run isn't allowed, or null. */
export function refusal(key: string | undefined, url: string): string | null {
  if (!/^(sk|rk)_test_/.test(key ?? "")) return "STRIPE_SECRET_KEY isn't a test key";
  const address = URL.parse(url);
  return address?.protocol === "http:" && address.hostname === "localhost" ? null : "the dev server's address isn't on localhost";
}

/** The server can have another key than the one read here, so the checkout itself has to say it is a test. */
export function isTestCheckout(url: string): boolean {
  const { hostname, pathname } = new URL(url);
  return hostname === "checkout.stripe.com" && pathname.includes("/cs_test_");
}

/** The first line of an error, without what may not be printed. */
export const printable = (error: unknown) =>
  (error instanceof Error ? error.message : String(error))
    .split("\n")[0]
    .replace(/https?:\/\/\S+/g, "<address>")
    .replace(/\S+@\S+\.\w+/g, "<email>")
    .replace(/\b(sk|rk|whsec)_\w+/g, "<key>");

const RESTART = "Stop the dev server in this folder and run this again, and it starts its own.";

/** The running server and its log, or one started for this run. */
async function devServer(settings: NodeJS.ProcessEnv, guest: boolean): Promise<{ url: string; log: () => string; child?: ChildProcess }> {
  const running = existsSync(".dev-url") ? readFileSync(".dev-url", "utf8").trim() : "";
  if (running) {
    const refused = refusal(settings.STRIPE_SECRET_KEY, running); // before anything is sent there
    if (refused) throw new Error(refused);
    if ((await fetch(running).catch(() => null)) && guest) throw new Error(`a server is running, and a guest's run needs its own. ${RESTART}`);
    if (await fetch(running).catch(() => null))
      return { url: running, log: () => (existsSync(".dev-server.log") ? readFileSync(".dev-server.log", "utf8") : "") };
  }
  let output = "";
  const child = spawn(process.execPath, ["scripts/dev.mjs"], {
    // A made-up signing secret is enough to sell: no webhook arrives here, and the buyer's return adds the pack.
    env: {
      ...process.env,
      ...(guest && { SPRITE_FAKE: "1", DAILY_BUDGET_USD: "0" }),
      RESEND_API_KEY: "",
      STRIPE_WEBHOOK_SECRET: settings.STRIPE_WEBHOOK_SECRET || `whsec_${randomBytes(24).toString("hex")}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  for (let waited = 0; waited < 90_000 && child.exitCode === null; waited += 500) {
    await sleep(500);
    const url = /Local:\s+(http:\/\/localhost:\d+)/.exec(stripVTControlCharacters(output))?.[1];
    if (url && (await fetch(url).catch(() => null))) return { url, log: () => output, child };
  }
  child.kill();
  throw new Error("the dev server didn't start");
}

/** Resend's own test address, so nothing bounces if this server does send mail. */
const newAddress = () => `delivered+buy-pack-${randomUUID().slice(0, 8)}@resend.dev`;

/** Signs in by the emailed link, which a server without RESEND_API_KEY prints to its log. */
async function signIn(page: Page, url: string, log: () => string, address: string) {
  const links = () => stripVTControlCharacters(log()).match(/(?<=sign-in link: )\S+/g) ?? [];
  const overLimit = () => log().split("over a daily limit").length;
  const seen = links().length;
  const limited = overLimit();
  await page.goto(`${url}/sign-in?next=/account`);
  await page.getByLabel("Email").fill(address);
  await page.getByRole("button", { name: "Email me a link" }).click();
  for (let waited = 0; waited < 20_000; waited += 500) {
    await sleep(500);
    if (overLimit() > limited) throw new Error("the sign-in email limit is used up: 20 a day from one computer, 80 in total");
    const link = links()[seen];
    if (!link) continue;
    if (new URL(link).origin !== url) throw new Error(`the sign-in link leads to another server. ${RESTART}`);
    await page.goto(link);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(`${url}/account`);
    return;
  }
  throw new Error(`no sign-in link in the server's log: it emails them, or its log isn't .dev-server.log. ${RESTART}`);
}

async function balance(page: Page): Promise<number> {
  const text = await page.getByText(/^You have \d+ coins?\.$/).textContent();
  return Number(/\d+/.exec(text ?? "")![0]);
}

/** Fills Stripe's payment page and pays. Stripe asks a guest for their address too. */
async function payWithTestCard(page: Page, address?: string) {
  await page.waitForURL((to) => to.hostname === "checkout.stripe.com", { timeout: 30_000 });
  if (!isTestCheckout(page.url())) throw new Error("the checkout isn't a test one, so no card was typed");

  // Stripe puts the card form in an iframe on some pages and in the page on others.
  const find = async (selector: string) => {
    for (let waited = 0; waited < 20_000; waited += 500) {
      for (const frame of page.frames()) {
        const found = frame.locator(selector).first();
        if (await found.isVisible().catch(() => false)) return found;
      }
      await sleep(500);
    }
    throw new Error(`Stripe's page shows no ${selector}`);
  };
  const fill = async (name: string, value: string) => (await find(`input[name="${name}"]`)).fill(value);

  if (address) await fill("email", address);
  // The card fields open only once Card is chosen.
  await (await find('[data-testid="payment-accordion-wrapper"]')).getByText("Card", { exact: true }).click();
  await fill("number", "4242424242424242");
  await fill("expiry", "12 / 39");
  await fill("cvc", "123");
  await fill("name", "Test Buyer");
  await (await find('select[name="country"]')).selectOption("US");
  await fill("addressLine1", "510 Townsend St");
  await fill("locality", "San Francisco");
  await fill("postalCode", "94103");
  await (await find('select[name="administrativeArea"]')).selectOption("CA");
  // Saving the card with Link would ask for a phone number. The box is drawn over, so a script unticks it.
  for (const frame of page.frames())
    await frame
      .evaluate(() => document.querySelectorAll<HTMLInputElement>('input[name="linkOptIn"]').forEach((box) => box.checked && box.click()))
      .catch(() => {});
  await (await find('[data-testid="payment-form-submit-button"]')).click();
}

/** The whole way of a guest: buys, spends one coin in the same browser and signs in with the address they paid with. */
async function buyAsGuest(page: Page, { url, log }: { url: string; log: () => string }) {
  const address = newAddress();
  const left = async () => Number(/\d+/.exec((await page.getByText(/^\d+ coins?$/).textContent({ timeout: 30_000 })) ?? "")![0]);
  // As app/match/actions.ts sets it.
  await page.context().addCookies([{ name: ACCESS_COOKIE, value: accessToken(), url, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(url);
  await page.getByRole("link", { name: /coins for/ }).click();
  await page.getByRole("button", { name: "Checkout as guest" }).click();
  await payWithTestCard(page, address);
  await page.waitForURL(`${url}/`, { timeout: 90_000 });
  console.log(`coins after paying as a guest: ${await left()}`);

  const photo = await page.screenshot({ type: "jpeg" });
  await page.locator('input[type="file"]').setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: photo });
  await page.getByRole("button", { name: /Make my sprite/ }).click();
  await page.getByRole("link", { name: /Save|Download/ }).first().waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: /New photo/ }).click();
  await page.getByRole("button", { name: "Choose a photo" }).waitFor();
  const before = await left();
  console.log(`coins after one sprite: ${before}`);

  await signIn(page, url, log, address);
  const moved = await balance(page);
  console.log(`coins on the account after signing in with that address: ${moved}`);
  await page.getByRole("button", { name: /^\d+ coins?$/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(`${url}/sign-in?next=/account`);
  await page.goto(url);
  await page.getByRole("button", { name: /New photo/ }).click(); // the sprite made above shows first
  await page.getByRole("link", { name: /coins for/ }).waitFor();
  console.log("coins in the browser after signing out: 0");
  if (before !== 9 || moved !== 9) throw new Error("the coins don't add up");
}

async function main() {
  // The same order as the server: the environment first, then .env.local.
  const settings = { ...(existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {}), ...process.env };
  const refused = refusal(settings.STRIPE_SECRET_KEY, "http://localhost");
  if (refused) throw new Error(refused);

  const guest = process.argv.includes("--guest");
  // A guest's access cookie is made from these two, here and on the server. A member's run needs the first, to count checkouts, and any value will do.
  for (const name of ["TYPESAFE_API_KEY", "MATCH_ACCESS_CODE"]) if (guest || !settings[name]) process.env[name] = randomBytes(24).toString("hex");
  const server = await devServer(settings, guest);
  // SHOT_BROWSER is for a machine whose Playwright cache has another Chromium than this version wants.
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SHOT_BROWSER }).catch((error) => {
    server.child?.kill();
    throw error;
  });
  try {
    const page = await browser.newPage();
    if (guest) return await buyAsGuest(page, server);
    await signIn(page, server.url, server.log, newAddress());
    const before = await balance(page);
    console.log(`balance before: ${before}`);

    await page.getByRole("button", { name: "Account", exact: true }).or(page.getByRole("button", { name: /^\d+ coins?$/ })).click();
    const buy = page.getByRole("button", { name: /coins for/ });
    if (!(await buy.waitFor({ timeout: 5000 }).then(() => true, () => false)))
      throw new Error(`the server sells no packs: it lacks a STRIPE_ setting. ${RESTART}`);
    await buy.click();
    await payWithTestCard(page);
    await page.waitForURL(`${server.url}/account`, { timeout: 90_000 });
    const after = await balance(page);
    console.log(`balance after: ${after}`);
    if (after <= before) throw new Error("paid, but the balance didn't go up");
  } finally {
    await browser.close();
    server.child?.kill();
  }
}

if (import.meta.main)
  main().catch((error) => {
    console.error(`buy-pack: ${printable(error)}`);
    process.exitCode = 1;
  });
