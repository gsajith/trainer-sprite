import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { errorLines, isTestCheckout, printable, refusal } from "./buy-pack.ts";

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
    expect(await new Promise((done) => child.on("close", done))).toBe(1);
    expect(errors).toMatch(/^buy-pack: a dev server is running .* RESEND_API_KEY it would send a real email/m);
    expect(asked).toEqual(["GET /"]);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 20_000); // the script loads Playwright and Stripe, which takes long on a busy machine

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
