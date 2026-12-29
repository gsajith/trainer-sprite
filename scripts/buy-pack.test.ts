import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { errors } from "playwright-core";
import { expect, test, vi } from "vitest";
import { errorLines, isTestCheckout, payTwice, printable, refusal } from "./buy-pack.ts";

test("a run stops while a dev server is running, before it asks that one for a link", async () => {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    response.end();
  });
  await new Promise<void>((done) => server.listen(0, "localhost", done));
  const dir = mkdtempSync(join(tmpdir(), "buy-pack-test-"));
  try {
    writeFileSync(join(dir, ".dev-url"), `http://localhost:${(server.address() as AddressInfo).port}\n`);
    // This folder has no scripts/dev.mjs, so without the refusal the run fails to start a server and buys nothing.
    const env = { ...process.env, STRIPE_SECRET_KEY: "sk_test_x" };
    const child = spawn(process.execPath, [resolve(import.meta.dirname, "buy-pack.ts")], { cwd: dir, env });
    let errors = "";
    child.stderr.on("data", (chunk) => (errors += chunk));
    expect(await new Promise((done) => child.on("close", done))).toBe(2);
    expect(errors).toMatch(/^buy-pack: could not run: a dev server is running .* RESEND_API_KEY it would send a real email/m);
    expect(asked).toEqual(["GET /"]);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only a test key may run", () => {
  for (const key of ["sk_test_x", "rk_test_x"]) expect(refusal(key)).toBeNull();
  for (const key of ["sk_live_x", "rk_live_x", "", undefined]) expect(refusal(key)).toMatch(/test key/);
});

test("only Stripe's own test checkout gets the card", () => {
  expect(isTestCheckout("https://checkout.stripe.com/c/pay/cs_test_abc#x")).toBe(true);
  expect(isTestCheckout("https://checkout.stripe.com/c/pay/cs_live_abc#cs_test_")).toBe(false);
  expect(isTestCheckout("https://example.com/c/pay/cs_test_abc")).toBe(false);
});

test("an error line loses addresses, emails and keys", () => {
  const line = printable(new Error("goto http://localhost:1/sign-in/link?token=abc for a.b+c@resend.dev with sk_test_123 failed\nCall log: secret"));
  expect(line).toBe("goto <address> for <email> with <key> failed");
});

test("the server's errors name what broke, and nothing private", () => {
  const output = [
    '\u001b[31m⨯\u001b[39m Error [NeonDbError]: column "refunded" of relation "credit_purchases" does not exist',
    "    at async run (lib/match-store.ts:51:3)",
    "> 51 |   throw new Error(secret)",
    "  digest: '1906560860'",
    "Error: Cookies can only be modified in a Server Action or Route Handler.",
    "Error: Cookies can only be modified in a Server Action or Route Handler.",
    "",
    "no answer from postgresql://owner:npg_pass@ep-one.neon.tech/db?sslmode=require",
    "coins=Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm8; code hunter2 refused for ada@example.com, sk_test_123",
  ].join("\n");
  expect(errorLines(output, { MATCH_ACCESS_CODE: "hunter2" })).toEqual([
    '⨯ Error [NeonDbError]: column "refunded" of relation "credit_purchases" does not exist',
    "Error: Cookies can only be modified in a Server Action or Route Handler.",
    "no answer from <address>",
    "coins=<token>; code <setting> refused for <email>, <key>",
  ]);
});

test("a secret setting is taken out whole, and so are the parts of the database's address", () => {
  const settings = { MATCH_ACCESS_CODE: "test", STRIPE_SECRET_KEY: "sk_test_abc", DATABASE_URL: "postgresql://owner:p%21ss@ep-one.neon.tech/db" };
  expect(printable("sk_test_abc, test", settings)).toBe("<setting>, <setting>");
  expect(printable("getaddrinfo ENOTFOUND ep-one.neon.tech", settings)).toBe("getaddrinfo ENOTFOUND <setting>");
  expect(printable("user owner with p!ss or p%21ss for ada%40example.com", settings)).toBe("user <setting> with <setting> or <setting> for <email>");
  expect(printable("p%zz9", { DATABASE_URL: "postgresql://owner:p%zz9@ep-one.neon.tech/db" })).toBe("<setting>");
});

const slow = () => Promise.reject(new errors.TimeoutError("waiting took too long"));
const OPEN = { status: "open", payment_status: "unpaid", url: "https://checkout.stripe.com/c/pay/cs_test_a" } as const;

test("a payment that takes too long is tried once more while Stripe says it is unpaid, on the same checkout", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const pay = vi.fn<(again?: string) => Promise<unknown>>().mockImplementationOnce(slow).mockResolvedValue(null);
  await payTwice(pay, async () => OPEN);
  expect(pay.mock.calls).toEqual([[undefined], [OPEN.url]]);
  expect(log.mock.calls.flat()).toEqual(["the checkout at Stripe: open and unpaid", "paying once more"]);
  log.mockRestore();
});

test.each([
  ["paid", async () => ({ status: "complete", payment_status: "paid", url: OPEN.url }) as const, 1, "the checkout at Stripe: paid"],
  ["expired", async () => ({ status: "expired", payment_status: "unpaid", url: OPEN.url }) as const, 1, "the checkout at Stripe: expired"],
  ["unknown to us", () => Promise.reject(new Error("offline")), 1, "Stripe doesn't say how the checkout is"],
  ["still unpaid after the second try", async () => OPEN, 2, "the checkout at Stripe: open and unpaid"],
])("a checkout that is %s isn't paid again, and the run fails with what took too long", async (_, ask, tries, says) => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const pay = vi.fn(slow);
  await expect(payTwice(pay, ask)).rejects.toThrow("waiting took too long");
  expect(pay).toHaveBeenCalledTimes(tries);
  expect(log).toHaveBeenLastCalledWith(says);
  log.mockRestore();
});

test("anything else that goes wrong while paying isn't tried again", async () => {
  const pay = vi.fn(() => Promise.reject(new Error("the checkout isn't a test one")));
  await expect(payTwice(pay, async () => OPEN)).rejects.toThrow("test one");
  expect(pay).toHaveBeenCalledOnce();
});
