// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { BuyPack } from "./account";

vi.mock("next/navigation", () => ({ usePathname: () => "/account", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));
const buyPack = vi.fn<(...asked: unknown[]) => Promise<string | null>>(async () => "https://checkout.stripe.com/c/1");
vi.mock("./actions", () => ({ buyPack: (...asked: unknown[]) => buyPack(...asked) }));

test.each([["as it was left", false], ["loaded again", true]])("backing out of the account button's checkout is reported once, on the page %s", async (_, again) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  const assign = vi.spyOn(location, "assign").mockImplementation(() => {});
  const page = document.createElement("div");
  const load = async () => {
    const root = createRoot(page);
    await act(async () => root.render(createElement(BuyPack, { credits: 0, className: "" })));
    return () => act(async () => root.unmount());
  };
  const comeBack = () => act(async () => void window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })));

  let leave = await load();
  await act(async () => page.querySelector("button")!.click());
  expect(assign).toHaveBeenCalledOnce();
  const { attempt } = buyPack.mock.lastCall![3] as { attempt: string };
  expect(buyPack).toHaveBeenLastCalledWith("/account", false, 10, { attempt, detail: "account" });
  expect(fetch).not.toHaveBeenCalled(); // the action notes the start and the press

  for (let i = 0; i < 2; i++) {
    if (again) {
      await leave();
      leave = await load();
    } else await comeBack();
  }
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)))).toEqual([{ stage: "back", detail: "cancelled", attempt }]);
  await leave();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
