import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";
import { PACKS, priceSetting } from "../lib/pack";
import { buildCommand } from "../vercel.json";

const PRICES = Object.fromEntries(PACKS.map((pack) => [priceSetting(pack), "price_x"]));

/** Runs what a build for the site runs first, before it touches the database. */
function check(settings: Record<string, string>) {
  const [first] = buildCommand.split(" && ");
  const { status, stderr } = spawnSync(first, { shell: true, encoding: "utf8", env: { NODE_ENV: "production", PATH: process.env.PATH, ...settings } });
  return { status, stderr };
}

test.each(Object.keys(PRICES))("a build for the site stops without %s and names it", (name) => {
  const { status, stderr } = check({ ...PRICES, STRIPE_SECRET_KEY: "sk_test_x", [name]: "" });
  expect(status).toBe(1);
  expect(stderr).toContain(`but ${name} isn't`);
});

test("a build goes on with every price setting, and without Stripe's key", () => {
  expect(check({ ...PRICES, STRIPE_SECRET_KEY: "sk_test_x" }).status).toBe(0);
  expect(check({}).status).toBe(0);
});
