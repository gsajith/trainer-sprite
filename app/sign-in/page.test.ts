import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import SignInPage from "./page";

let signedIn: { id: string; email: string } | null;
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, hasGoogle: () => true, member: async () => signedIn }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/sign-in",
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
}));

/** Renders the page at this address. */
const page = async (address: string) => {
  const searchParams = Promise.resolve(Object.fromEntries(URL.parse(address, "http://localhost")!.searchParams));
  return renderToStaticMarkup(await SignInPage({ params: Promise.resolve({}), searchParams }));
};
const goneTo = (address: string) => page(address).then(() => "nowhere", (error: Error) => error.message);

beforeEach(() => {
  signedIn = null;
});

test("a guest can sign in there and buys nothing, also by a link from when it was the way to a pack", async () => {
  for (const address of ["/sign-in?next=/", "/sign-in?buy=1&next=/"]) {
    const html = await page(address);
    expect(html).toMatch(/>Sign in with your email<.*Sign in with Google/);
    expect(html).not.toMatch(/guest|coins/i);
  }
});

test("a member goes on to the page they came from, and never off the site", async () => {
  signedIn = { id: "ada", email: "ada@example.com" };
  expect(await goneTo("/sign-in?next=%2Fmatch%3Fa%3D1")).toBe("redirect to /match?a=1");
  expect(await goneTo("/sign-in?next=%2F%2Fevil.example")).toBe("redirect to /");
});

test("a sign-in that failed shows why, with the field out for a new link but not after Google", async () => {
  const link = await page("/sign-in?error=link&next=/");
  expect(link).toContain("That link has expired.");
  expect(link).toMatch(/>Email me a link</);
  const google = await page("/sign-in?error=google&next=/");
  expect(google).toContain("Google sign-in didn&#x27;t finish.");
  expect(google).toMatch(/>Sign in with your email</);
});
