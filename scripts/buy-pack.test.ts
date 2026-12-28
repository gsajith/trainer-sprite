import { expect, test } from "vitest";
import { isTestCheckout, printable, refusal } from "./buy-pack.ts";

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
