import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setQuery } from "@/lib/match-store";
import SignInPage from "./page";

// Stripe's own library runs. Only its network, who is signed in and the database are faked.
let signedIn: { id: string; email: string } | null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, hasGoogle: () => true, member: async () => signedIn }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/sign-in",
  useSearchParams: () => new URLSearchParams(),
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
}));

const CHECKOUT = "https://checkout.stripe.com/c/pay/cs_test_1";
const stripe = vi.fn<typeof fetch>();
vi.spyOn(console, "error").mockImplementation(() => {});
/** Renders the page at this address. */
const page = async (address: string) => {
  const searchParams = Promise.resolve(Object.fromEntries(URL.parse(address, "http://localhost")!.searchParams));
  return renderToStaticMarkup(await SignInPage({ params: Promise.resolve({}), searchParams }));
};
const goneTo = (address: string) => page(address).then(() => "nowhere", (error: Error) => error.message);
const BUYING = "/sign-in?buy=1&next=%2Fmatch%3Fa%3D1";

beforeEach(() => {
  signedIn = null;
  setQuery(async () => [{ balance: 0 }]);
  vi.stubGlobal("fetch", stripe);
  stripe.mockReset().mockImplementation(async () => Response.json({ id: "cs_test_1", object: "checkout.session", url: CHECKOUT }));
  for (const [name, value] of Object.entries({ TYPESAFE_API_KEY: "set", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_PRICE_ID: "price_1", STRIPE_WEBHOOK_SECRET: "whsec_x", BETTER_AUTH_URL: "http://localhost" }))
    vi.stubEnv(name, value);
});
afterEach(() => vi.unstubAllEnvs());

test("on the way to a pack a guest can check out as a guest or sign in, and the plain page only signs in", async () => {
  const buying = await page(BUYING);
  expect(buying).toMatch(/>Checkout as guest<\/button>.*Coins stay in this browser\. Sign in below to use your coins everywhere\..*>Email me a link<.*Continue with Google/);
  for (const plain of [await page("/sign-in?next=/"), (vi.stubEnv("STRIPE_PRICE_ID", ""), await page(BUYING))]) {
    expect(plain).toContain("Email me a link");
    expect(plain).not.toMatch(/guest|coins/i);
  }
  expect(stripe).not.toHaveBeenCalled();
});

test("signing in on the way to a pack leads on to the checkout, and that leads back to the page it began on", async () => {
  signedIn = { id: "ada", email: "ada@example.com" };
  expect(await goneTo(BUYING)).toBe(`redirect to ${CHECKOUT}`);
  const asked = new URLSearchParams(String(stripe.mock.calls[0][1]?.body));
  expect([asked.get("client_reference_id"), asked.get("cancel_url")]).toEqual(["ada", "http://localhost/match?a=1"]);
  stripe.mockClear();
  expect(await goneTo("/sign-in?next=%2Fmatch%3Fa%3D1")).toBe("redirect to /match?a=1");
  expect(stripe).not.toHaveBeenCalled();
});

test("when the checkout doesn't open, a member gets back to the page they came from", async () => {
  signedIn = { id: "ada", email: "ada@example.com" };
  stripe.mockImplementation(async () => Response.json({ error: { type: "invalid_request_error" } }, { status: 400 }));
  expect(await goneTo(BUYING)).toBe("redirect to /match?a=1");
});

test("a sign-in that failed on the way to a pack shows why, and the way to the pack is still there", async () => {
  const failed = `/sign-in?error=link&next=${encodeURIComponent(BUYING)}`; // where an old link leads
  const html = await page(failed);
  expect(html).toContain("That link was already used or has expired.");
  expect(html).toContain("Checkout as guest");
  signedIn = { id: "ada", email: "ada@example.com" };
  expect(await goneTo(failed)).toBe("redirect to /match?a=1"); // Stripe's page, left with the browser's Back, comes by the used link
  expect(stripe).not.toHaveBeenCalled();
});
