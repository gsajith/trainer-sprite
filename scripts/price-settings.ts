// Stops a build for the site when it has Stripe's key and a pack has no price setting. Without this the build goes through and
// every pack is gone from the site, with no error (canBuy in lib/credits.ts). Vercel runs it first (vercel.json).
import { PACKS, priceSetting } from "../lib/pack.ts";

const missing = process.env.STRIPE_SECRET_KEY ? PACKS.map(priceSetting).filter((name) => !process.env[name]) : [];
if (missing.length) {
  console.error(`STRIPE_SECRET_KEY is set, but ${missing.join(" and ")} isn't. No pack would be for sale.`);
  process.exit(1);
}
