/** The packs for sale, the smallest first. Stripe charges the prices that its own settings name, and these are what the page says. So change both: a pack whose two prices differ opens no checkout (lib/credits.ts). */
export const PACKS = [
  { credits: 10, dollars: 3 },
  { credits: 30, dollars: 7 },
  { credits: 100, dollars: 20 },
];
export type Pack = (typeof PACKS)[number];

/** The smallest, which the others are compared with. */
export const PACK = PACKS[0];

/** The setting that names Stripe's price of a pack: STRIPE_PRICE_ID for the smallest, STRIPE_PRICE_ID_30 for the one of 30, and so on. */
export const priceSetting = (pack: Pack) => (pack === PACK ? "STRIPE_PRICE_ID" : `STRIPE_PRICE_ID_${pack.credits}`);

/** The pack of so many credits, which a browser asks for by that number. Undefined when none has it. */
export const packOf = (credits: unknown): Pack | undefined => PACKS.find((pack) => pack.credits === credits);

/** How many dollars fewer it costs than as many credits in packs of the smallest size. */
export const saved = ({ credits, dollars }: Pack) => (credits / PACK.credits) * PACK.dollars - dollars;

/** What a visitor reads for so many credits. */
export const inCredits = (count: number) => (count === 1 ? "1 coin" : `${count} coins`);

/** How many credits a sprite takes. The drawing takes exactly one (lib/runs.ts), so this only says so. */
export const CREDITS_A_SPRITE: number = 1;

/** The page that sells all of them. */
export const COINS_PAGE = "/coins";
/** The page that says what is free and what coins buy. Its packs lead to the page above once they are paid for. */
export const PRICING_PAGE = "/pricing";

/** In the address of the home page or the page of packs after paying, from the route that asked Stripe: the credits are there. */
export const COINS_ADDED = "coins=added";
/** In the home page's, with the attempt's number after it: they aren't there yet, because the payment isn't confirmed or something didn't answer. */
export const COINS_WAIT = "coins=wait";
