// `npm run buy-pack`: signs in as a new member on a dev server of its own, buys one pack with Stripe's
// test card in a headless browser, and prints the balance before and after. Sandbox only. It prints no
// key, cookie, address of a page or email address, because what it prints can end up in this public repo.
//
// `npm run buy-pack -- --guest` buys 30 coins with a photo chosen and without signing in, checks that no sprite
// is made before the key is pressed, makes one, then signs in with the address it paid with and prints what moved. Then another browser buys as a
// guest, gets a refund, and backs out of a second checkout. A browser without cookies has to get no checkout. Each run also prints which stages were counted (lib/attempts.ts). Its server has the fake generator, no
// free sprites.
//
// Before it starts it checks the database and Stripe, and exits with 2 when it could not run, which says nothing about the code.
// When a payment takes too long it prints what Stripe says of the checkout, and pays once more when it is still unpaid.
// When it fails it exits with 1 and also prints the errors of its server.
//
// At the end it deletes the members, packs, sprites and stages that it made. With --keep they stay.
//
// It starts its server without a RESEND_API_KEY, so that it prints the sign-in links instead of emailing them.
// It doesn't start while the server that .dev-url names is running: that one can have the key, and Next.js
// allows one server per folder.
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { unescape } from "node:querystring"; // unlike decodeURIComponent it takes a stray %
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv, stripVTControlCharacters } from "node:util";
import { neon } from "@neondatabase/serverless";
import { type Browser, type BrowserContext, chromium, errors, type Page } from "playwright-core";
import Stripe from "stripe";
import { PACKS, priceSetting } from "../lib/pack.ts";
import { clearRows, newAddress } from "./buy-pack-rows.ts";
import { checkDatabase, checkStripe, CouldNotRunError, exitCode } from "./preflight.ts";

/** Why a run isn't allowed, or null. */
export const refusal = (key: string | undefined) => (/^(sk|rk)_test_/.test(key ?? "") ? null : "could not run: STRIPE_SECRET_KEY isn't a test key");

/** The server can have another key than the one read here, so the checkout itself has to say it is a test. */
export function isTestCheckout(url: string): boolean {
  const { hostname, pathname } = new URL(url);
  return hostname === "checkout.stripe.com" && pathname.includes("/cs_test_");
}

/** The values of our secret settings, and the parts of an address with a password in it. The longest first, so that a short one can't break up a longer one. */
function secrets(settings: Record<string, string | undefined>): string[] {
  const values = Object.entries(settings).flatMap(([name, value]) => (value && /(KEY|SECRET|TOKEN|_CODE|_URL)$/.test(name) ? [value] : []));
  const parts = values.flatMap((value) => {
    const address = URL.parse(value);
    return address?.password ? [address.hostname, address.username, address.password, unescape(address.password)] : [];
  });
  return [...values, ...parts].filter((value) => value.length > 3).sort((a, b) => b.length - a.length);
}

/** The first line of an error, without what may not be printed: our secret settings, and whatever looks like an address, a key or a token. */
export function printable(error: unknown, settings: Record<string, string | undefined> = {}): string {
  let line = (error instanceof Error ? error.message : String(error)).split("\n")[0];
  for (const secret of secrets(settings)) line = line.replaceAll(secret, "<setting>");
  return line
    .replace(/\b[a-z]+:\/\/\S+/gi, "<address>")
    .replace(/\S+(@|%40)[\w.-]+/g, "<email>")
    .replace(/\b(sk|rk|whsec|price)_\w+/g, "<key>")
    .replace(/[\w-]{32,}/g, "<token>");
}

/** The errors in what a server wrote to its error output, as lines that may be printed: the last 20, each once, without the code that Next.js quotes. */
export const errorLines = (output: string, settings?: Record<string, string | undefined>) => {
  const lines = stripVTControlCharacters(output).split("\n").map((line) => line.trim());
  const errors = lines.filter((line) => /error|fail|lacks|refuse|broke|no answer|\bnot\b|didn't|^code: /i.test(line) && !/^(at |>? ?\d+ \|)/.test(line));
  return [...new Set(errors.map((line) => printable(line, settings)))].slice(-20);
};

/** The environment first, then .env.local: the same order as the server. */
export const readSettings = (): NodeJS.ProcessEnv => ({ ...(existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {}), ...process.env });

/** The error output of the server that this run started. */
let serverErrors = "";

type Server = { url: string; log: () => string; child: ChildProcess };

/** What this run made, to delete it at the end. */
const made = { addresses: new Set<string>(), checkouts: new Set<string>(), attempts: new Set<string>() };

/** Notes every attempt to buy that a page of our own server starts, also one that never gets to a checkout. */
const noteAttempts = (context: BrowserContext, url: string) =>
  context.on("request", (request) => {
    if (new URL(request.url()).origin !== url) return;
    for (const [, attempt] of (request.postData() ?? "").matchAll(/"attempt":"([0-9a-f-]{36})"/g)) made.attempts.add(attempt);
  });

/** Stops when a run can't start, before it makes anything. */
async function preflight(settings: NodeJS.ProcessEnv) {
  const running = existsSync(".dev-url") ? readFileSync(".dev-url", "utf8").trim() : "";
  if (running && (await fetch(running).catch(() => null)))
    throw new CouldNotRunError("could not run: a dev server is running in this folder. If it has a RESEND_API_KEY it would send a real email to a made-up address. Stop it and run this again, and it starts its own without the key.");
  await Promise.all([checkDatabase(settings.DATABASE_URL), checkStripe(settings.STRIPE_SECRET_KEY!)]);
}

/** Starts a server for this run. */
async function devServer(settings: NodeJS.ProcessEnv, guest: boolean): Promise<Server> {
  let output = "";
  const child = spawn(process.execPath, ["scripts/dev.mjs"], {
    env: {
      ...process.env,
      ...(guest && { SPRITE_FAKE: "1", DAILY_BUDGET_USD: "0" }),
      RESEND_API_KEY: "",
      BETTER_AUTH_SECRET: madeUp(), // sign-in emails are counted by a hash with it, and nothing is emailed here, so each run gets its own 20 a day
      DATABASE_URL: settings.DATABASE_URL, // the one that was checked and that this run's rows are deleted from, and not one from another env file
      STRIPE_SECRET_KEY: settings.STRIPE_SECRET_KEY, // the test key that was checked, and not one from another env file
      STRIPE_WEBHOOK_SECRET: settings.STRIPE_WEBHOOK_SECRET,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => {
    output += chunk;
    serverErrors += chunk;
  });
  for (let waited = 0; waited < 90_000 && child.exitCode === null; waited += 500) {
    await sleep(500);
    const url = /Local:\s+(http:\/\/localhost:\d+)/.exec(stripVTControlCharacters(output))?.[1];
    if (url && (await fetch(url).catch(() => null))) return { url, log: () => output, child };
  }
  child.kill();
  throw new Error("the dev server didn't start");
}

const madeUp = () => randomBytes(24).toString("hex");

/** An address for this run, which goes with its rows. */
function ownAddress(): string {
  const address = newAddress();
  made.addresses.add(address);
  return address;
}

/** Signs in on the account page. */
async function signIn(page: Page, url: string, log: () => string, address: string) {
  await page.goto(`${url}/sign-in?next=/account`);
  await openEmailedLink(page, url, log, address);
  await page.waitForURL(`${url}/account`);
}

/** Signs in on the sign-in page it is on, by the emailed link, which a server without RESEND_API_KEY prints to its log. */
async function openEmailedLink(page: Page, url: string, log: () => string, address: string) {
  const links = () => stripVTControlCharacters(log()).match(/(?<=sign-in link: )\S+/g) ?? [];
  const seen = links().length;
  await page.getByRole("button", { name: "Sign in with your email" }).click();
  await page.getByLabel("Email").fill(address);
  await page.getByRole("button", { name: "Email me a link" }).click();
  for (let waited = 0; waited < 20_000; waited += 500) {
    await sleep(500);
    const link = links()[seen];
    if (!link) continue;
    if (new URL(link).origin !== url) throw new Error("the sign-in link leads to another server");
    await page.goto(link);
    return page.getByRole("button", { name: "Sign in" }).click();
  }
  throw new Error("no sign-in link in the server's log");
}

async function balance(page: Page): Promise<number> {
  const text = await page.getByText(/^You have \d+ coins?\.$/).textContent();
  return Number(/\d+/.exec(text ?? "")![0]);
}

/** Waits for Stripe's payment page and gives the checkout's id. */
async function testCheckout(page: Page): Promise<string> {
  await page.waitForURL((to) => to.hostname === "checkout.stripe.com", { timeout: 30_000 });
  if (!isTestCheckout(page.url())) throw new Error("the checkout isn't a test one, so no card was typed");
  const checkout = /cs_test_\w+/.exec(page.url())![0];
  made.checkouts.add(checkout);
  return checkout;
}

type Asked = Pick<Stripe.Checkout.Session, "status" | "payment_status" | "url">;

/**
 * Pays, and when that takes too long prints what Stripe says of the checkout. While it is still open and unpaid it pays once more, on the
 * address of the checkout that `pay` then gets.
 */
export async function payTwice(pay: (again?: string) => Promise<unknown>, ask: () => Promise<Asked>): Promise<void> {
  for (let again: string | undefined; ; ) {
    try {
      return void (await pay(again));
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
      const asked = await ask().catch(() => null);
      const unpaid = asked?.status === "open" && asked.payment_status === "unpaid";
      // Each in words of our own, which a public comment may have (scripts/public-lines.ts).
      console.log(!asked ? "Stripe doesn't say how the checkout is" : unpaid ? "the checkout at Stripe: open and unpaid" : asked.payment_status === "paid" ? "the checkout at Stripe: paid" : asked.status === "expired" ? "the checkout at Stripe: expired" : "the checkout at Stripe: closed and unpaid");
      if (again || !unpaid || !asked.url) throw error;
      console.log("paying once more");
      again = asked.url;
    }
  }
}

/** Pays with the test card on the page that a pack key opened, and waits until the buyer is `back`. Gives the checkout's id. */
async function payWithTestCard(page: Page, settings: NodeJS.ProcessEnv, back: () => Promise<unknown>, address?: string): Promise<string> {
  const checkout = await testCheckout(page);
  const pay = async (again?: string) => {
    if (again) {
      await page.goto(again);
      await testCheckout(page);
    }
    await fillAndPay(page, address);
    await back();
  };
  await payTwice(pay, () => new Stripe(settings.STRIPE_SECRET_KEY!).checkout.sessions.retrieve(checkout));
  return checkout;
}

/** Fills Stripe's payment page and presses its key. Stripe asks a guest for their address too. */
async function fillAndPay(page: Page, address?: string) {
  // Stripe puts the card form in an iframe on some pages and in the page on others.
  const find = async (selector: string) => {
    for (let waited = 0; waited < 20_000; waited += 500) {
      for (const frame of page.frames()) {
        const found = frame.locator(selector).first();
        if (await found.isVisible().catch(() => false)) return found;
      }
      await sleep(500);
    }
    throw new errors.TimeoutError(`Stripe's page shows no ${selector}`);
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

/** The coins a guest sees on the home page. */
const guestCoins = async (page: Page) => Number(/\d+/.exec((await page.getByText(/^\d+ coins?$/).textContent({ timeout: 30_000 })) ?? "")![0]);

/** Pays and comes back to the home page. Gives the checkout's id. */
const payAsGuest = (page: Page, settings: NodeJS.ProcessEnv, url: string, address: string) => payWithTestCard(page, settings, () => page.waitForURL(`${url}/`, { timeout: 90_000 }), address);

const packKey = (page: Page, credits: number) => page.getByRole("button", { name: new RegExp(`^${credits} coins`) });
const coinSlot = (page: Page) => page.getByRole("button", { name: /Need coins/ });

/** A guest with a photo buys 30, presses the key, and they sign in with the address they paid with. */
async function spendAndClaim(page: Page, { url, log }: Server, settings: NodeJS.ProcessEnv) {
  const address = ownAddress();
  await page.goto(url);
  await page.locator('input[type="file"]').setInputFiles("public/examples/beige/photo.jpg");
  let sent = 0;
  page.on("request", (request) => (sent += request.method() === "POST" && new URL(request.url()).pathname === "/api/sprite" ? 1 : 0));
  await page.getByRole("button", { name: /Make my sprite/ }).click();
  await packKey(page, 30).click();
  await testCheckout(page);
  if (sent) throw new Error("the photo went to the server before it was paid for");
  const checkout = await payAsGuest(page, settings, url, address);
  const key = page.getByRole("button", { name: /Make my sprite/ }); // it says "Choose a photo" without one
  await key.waitFor({ timeout: 60_000 });
  await sleep(3000);
  if (sent || (await guestCoins(page)) !== 30) throw new Error("a sprite was made after paying before anybody pressed the key");
  console.log("nothing was made after paying until the key was pressed");
  await key.click();
  await page.getByRole("link", { name: /Save|Download/ }).first().waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: /New photo/ }).click();
  await page.getByRole("button", { name: "Choose a photo" }).waitFor();
  const before = await guestCoins(page);
  console.log(`coins after one sprite: ${before}`);

  await signIn(page, url, log, address);
  const moved = await balance(page);
  console.log(`coins on the account after signing in with that address: ${moved}`);
  await page.getByRole("button", { name: /^\d+ coins?$/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(`${url}/sign-in?next=/account`);
  await page.goto(url);
  await page.getByRole("button", { name: /New photo/ }).click(); // the sprite made above shows first
  await coinSlot(page).waitFor();
  console.log("coins in the browser after signing out: 0");
  if (sent !== 1 || before !== 29 || moved !== 29) throw new Error("the coins don't add up");
  await compareStages(checkout, ["start make key", "pack", "checkout opened", "back paid", "confirmed", "sprite made", "sign-in"], settings);
}

/** A guest without a photo buys 10 and gets their money back, and the coins go. Then they back out of another checkout. */
async function refundAndReturn(page: Page, { url, log }: Server, settings: NodeJS.ProcessEnv) {
  const address = ownAddress();
  await page.goto(url);
  await coinSlot(page).click();
  await packKey(page, 10).click();
  const checkout = await payAsGuest(page, settings, url, address);
  console.log(`coins after paying as a guest: ${await guestCoins(page)}`);
  await refund(checkout, url, settings);
  await page.goto(url);
  if (!(await coinSlot(page).waitFor().then(() => true, () => false))) throw new Error("the refund didn't take the coins back"); // a guest with coins can't press it
  console.log("coins in the browser after the refund: 0");

  await coinSlot(page).click();
  await packKey(page, 100).click();
  const left = await testCheckout(page);
  await page.goBack();
  if (page.url() !== `${url}/`) throw new Error("Back from the checkout didn't lead to the page they came from");
  await packKey(page, 100).waitFor();
  console.log("backing out of a checkout led to the pack keys again");
  await compareStages(left, ["start coin slot", "pack", "checkout opened", "back cancelled"], settings);
  await signIn(page, url, log, address);
  const claimed = await balance(page);
  console.log(`coins on the account after the refund: ${claimed}`);
  if (claimed !== 0) throw new Error("the refunded pack moved to the account");
}

/** The database has each stage of this purchase that a buyer went through, and no other. They are written after the replies, so it looks for a while. */
async function compareStages(checkout: string, wanted: string[], settings: NodeJS.ProcessEnv) {
  const { metadata } = await new Stripe(settings.STRIPE_SECRET_KEY!).checkout.sessions.retrieve(checkout);
  const sql = neon(settings.DATABASE_URL!);
  let found: string[] = [];
  for (let waited = 0; waited < 10_000 && found.length < wanted.length; waited += 500) {
    await sleep(500);
    const rows = await sql.query("select trim(stage || ' ' || detail) as stage from checkout_events where attempt = $1", [metadata?.attempt]);
    found = rows.map(({ stage }) => String(stage));
  }
  if (found.sort().join() !== [...wanted].sort().join()) throw new Error("the stages that were counted aren't those of the purchase");
  console.log(`stages counted: ${wanted.length}`);
}

/** Stripe charges what the page says for every pack. */
async function comparePrices(settings: NodeJS.ProcessEnv) {
  const stripe = new Stripe(settings.STRIPE_SECRET_KEY!);
  for (const pack of PACKS) {
    const setting = priceSetting(pack);
    const id = settings[setting];
    if (!id) throw new CouldNotRunError(`could not run: there is no ${setting}`);
    const price = await stripe.prices.retrieve(id);
    if (price.unit_amount !== pack.dollars * 100 || price.currency !== "usd" || price.type !== "one_time") throw new Error("a pack costs something else in Stripe than on the page");
  }
  console.log("Stripe charges what the page says for each pack");
}

/** Refunds the payment in Stripe's sandbox and tells the server as Stripe would, because no webhook reaches it. */
async function refund(checkout: string, url: string, settings: NodeJS.ProcessEnv) {
  const stripe = new Stripe(settings.STRIPE_SECRET_KEY!);
  const { payment_intent } = await stripe.checkout.sessions.retrieve(checkout);
  const { charge } = await stripe.refunds.create({ payment_intent: payment_intent as string, expand: ["charge"] });
  const body = JSON.stringify({ id: "evt_buy_pack", object: "event", type: "charge.refunded", data: { object: charge } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload: body, secret: settings.STRIPE_WEBHOOK_SECRET! });
  const { status } = await fetch(`${url}/api/stripe/webhook`, { method: "POST", headers: { "stripe-signature": signature }, body });
  if (status !== 200) throw new Error(`the webhook answered ${status} to the refund`);
}

/** A browser that keeps no cookies couldn't hold the coins, so it gets no checkout. */
async function pressWithoutCookies(page: Page, { url }: Server) {
  await page.goto(url);
  await coinSlot(page).click();
  await page.context().clearCookies();
  const reply = page.waitForResponse((response) => response.request().method() === "POST" && response.url() === `${url}/`);
  await packKey(page, 10).click();
  const sent = await (await reply).request().allHeaders();
  if (sent.cookie) throw new Error("the press still brought a cookie, so it shows nothing");
  if (await page.waitForURL((to) => to.hostname === "checkout.stripe.com", { timeout: 10_000 }).then(() => true, () => false)) throw new Error("a browser without cookies got a checkout");
  console.log("a browser without cookies got no checkout");
}

async function main() {
  const settings = readSettings();
  const refused = refusal(settings.STRIPE_SECRET_KEY);
  if (refused) throw new CouldNotRunError(refused);
  await preflight(settings);

  const guest = process.argv.includes("--guest");
  // Keys the count of an address's checkouts, and any value will do. A guest's run opens more of them, so with a value of its own it leaves the others' hour alone.
  if (guest || !settings.TYPESAFE_API_KEY) process.env.TYPESAFE_API_KEY = madeUp();
  // Enough to sell: Stripe's webhooks don't arrive here, and the buyer's return adds the pack.
  settings.STRIPE_WEBHOOK_SECRET ||= `whsec_${madeUp()}`;
  const server = await devServer(settings, guest);
  // SHOT_BROWSER is for a machine whose Playwright cache has another Chromium than this version wants.
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SHOT_BROWSER }).catch(() => {
    server.child.kill();
    throw new CouldNotRunError("could not run: the browser didn't start. Is Playwright's Chromium installed?");
  });
  let closing: Promise<void> | undefined;
  /** Once: at the end, or when this is stopped before. */
  const close = () => (closing ??= closeAll(browser, server, settings));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => close().finally(() => process.exit(1)));
  try {
    const visitor = async () => {
      const context = await browser.newContext();
      noteAttempts(context, server.url);
      return context.newPage();
    };
    const page = await visitor();
    if (guest) {
      await pressWithoutCookies(await visitor(), server);
      await spendAndClaim(page, server, settings);
      return await refundAndReturn(await visitor(), server, settings);
    }
    await comparePrices(settings);
    await signIn(page, server.url, server.log, ownAddress());
    const before = await balance(page);
    console.log(`balance before: ${before}`);

    await page.getByRole("button", { name: "Account", exact: true }).or(page.getByRole("button", { name: /^\d+ coins?$/ })).click();
    const buy = page.getByRole("link", { name: "Buy more coins" });
    if (!(await buy.waitFor({ timeout: 5000 }).then(() => true, () => false)))
      throw new Error("the server sells no packs: it lacks a STRIPE_ setting");
    await buy.click();
    await packKey(page, 10).click();
    const checkout = await payWithTestCard(page, settings, () => page.getByText("10 coins added!").waitFor({ timeout: 90_000 }));
    await page.getByRole("button", { name: "Back to home" }).click();
    await page.waitForURL(`${server.url}/`);
    await page.goto(`${server.url}/account`);
    const after = await balance(page);
    console.log(`balance after: ${after}`);
    if (after <= before) throw new Error("paid, but the balance didn't go up");
    await compareStages(checkout, ["start coins page", "pack", "checkout opened", "back paid", "confirmed"], settings);
  } finally {
    await close();
  }
}

/** Ends the browser and the server, and then deletes what they made, so that nothing is written after it. */
async function closeAll(browser: Browser, { child }: Server, settings: NodeJS.ProcessEnv) {
  await browser.close();
  const stopped = new Promise((done) => (child.exitCode === null && child.signalCode === null ? child.once("exit", done) : done(0)));
  child.kill();
  await Promise.race([stopped, sleep(10_000, undefined, { ref: false })]);
  if (process.argv.includes("--keep")) return console.log("kept its members, packs, sprites and stages in the dev database");
  const sql = neon(settings.DATABASE_URL!);
  // Rows that stay don't make a purchase wrong, so this doesn't fail the run.
  await clearRows((text, values) => sql.query(text, values), made).then(
    ({ members, packs, sprites, stages }) => console.log(`deleted its own rows: ${members} members, ${packs} packs, ${sprites} sprites, ${stages} stages`),
    () => console.error("buy-pack: its rows are still in the dev database, because deleting them failed"),
  );
}

if (import.meta.main)
  main().catch((error) => {
    const settings = readSettings();
    for (const line of errorLines(serverErrors, settings)) console.error(`server: ${line}`);
    const kind = error instanceof Error && error.name !== "Error" ? `${error.name}: ` : "";
    console.error(`buy-pack: ${kind}${printable(error, settings)}`);
    process.exitCode = exitCode(error);
  });
