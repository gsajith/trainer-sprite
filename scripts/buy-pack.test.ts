import { expect, test } from "vitest";
import { errorLines, isTestCheckout, printable, refusal } from "./buy-pack.ts";

test("only a test key on localhost may run", () => {
  expect(refusal("sk_test_x", "http://localhost:3000")).toBeNull();
  expect(refusal("rk_test_x", "http://localhost:3000")).toBeNull();
  for (const key of ["sk_live_x", "rk_live_x", "", undefined]) expect(refusal(key, "http://localhost:3000")).toMatch(/test key/);
  for (const url of ["https://spritebooth.com", "http://localhost.example.com", "http://localhost@spritebooth.com", "http://192.168.1.2:3000", "nonsense"])
    expect(refusal("sk_test_x", url)).toMatch(/localhost/);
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
