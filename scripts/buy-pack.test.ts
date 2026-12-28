import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import nextConfig from "../next.config.ts";
import { errorLines, isTestCheckout, printable, refusal } from "./buy-pack.ts";

afterEach(() => vi.unstubAllEnvs());

test("only a development server without a Resend key says that it prints its links", async () => {
  const says = async (mode: string, key: string) => {
    vi.stubEnv("NODE_ENV", mode);
    vi.stubEnv("RESEND_API_KEY", key);
    return (await nextConfig.headers!()).flatMap(({ headers }) => headers).some(({ key, value }) => key === "X-Sign-In-Links" && value === "printed");
  };
  expect(await says("development", "")).toBe(true);
  expect(await says("development", "re_x")).toBe(false);
  expect(await says("production", "")).toBe(false);
  expect(await says("production", "re_x")).toBe(false);
});

test("a run by hand stops at a running server that could send real mail, before it asks for a link", async () => {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(`${request.method} ${request.url}`);
    response.end();
  });
  await new Promise<void>((done) => server.listen(0, "localhost", done));
  const dir = mkdtempSync(join(tmpdir(), "buy-pack-test-"));
  try {
    writeFileSync(join(dir, ".dev-url"), `http://localhost:${(server.address() as AddressInfo).port}\n`);
    // No browser at that path, so without the refusal the run ends there and buys nothing.
    const env = { ...process.env, STRIPE_SECRET_KEY: "sk_test_x", SHOT_BROWSER: join(dir, "none") };
    const child = spawn(process.execPath, [resolve(import.meta.dirname, "buy-pack.ts")], { cwd: dir, env });
    let errors = "";
    child.stderr.on("data", (chunk) => (errors += chunk));
    expect(await new Promise((done) => child.on("close", done))).toBe(1);
    expect(errors).toMatch(/^buy-pack: the running server has a RESEND_API_KEY.* could send a real email/m);
    expect(asked).toEqual(["GET /"]);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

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
