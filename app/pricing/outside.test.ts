// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { setQuery } from "@/lib/match-store";
import PricingPage from "./page";

vi.mock("./customize.png", () => ({ default: { src: "/customize.png" } })); // as Next.js imports it
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/auth/auth", () => ({ canSignIn: () => true, member: async () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/pricing", useSearchParams: () => new URLSearchParams(), redirect: () => expect.unreachable("nothing is for sale") }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("opening the page asks no other site for anything, also where buddies have a source", async () => {
  for (const name of ["DATABASE_URL", "TYPESAFE_API_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_ID", "STRIPE_PRICE_ID_30", "STRIPE_PRICE_ID_100"]) vi.stubEnv(name, "set");
  vi.stubEnv("CREATURE_SOURCE", "https://creatures.example");
  setQuery(async () => []);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (to: string | URL | Request) => (asked.push(to instanceof Request ? to.url : String(to)), new Response()));
  // Each picture, on the page or made by a script.
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement, to: string) {
    asked.push(to);
    src.set!.call(this, to);
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(new Proxy({}, { get: () => () => ({ data: [] }), set: () => true }) as never);

  const body = document.body.appendChild(document.createElement("div"));
  const root = createRoot(body);
  const page = await PricingPage();
  await act(async () => root.render(page));
  asked.push(...[...body.querySelectorAll("[src], [srcset], [style*='url(']")].map((one) => one.getAttribute("src") ?? one.getAttribute("srcset") ?? one.getAttribute("style")!));
  await act(async () => root.unmount());

  expect(asked.filter((to) => to.includes("customize"))).not.toEqual([]); // the picture with buddies is there
  expect(asked.filter((to) => !to.startsWith("data:") && to.replaceAll(location.origin, "").includes("//"))).toEqual([]);
});
