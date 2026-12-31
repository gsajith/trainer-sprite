// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SignInView } from "./sign-in-view";

const { magicLink, social } = vi.hoisted(() => ({ magicLink: vi.fn(), social: vi.fn() }));
vi.mock("@/lib/auth/client", () => ({ authClient: { signIn: { magicLink, social } } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/sign-in" }));

let root: Root;
let body: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const mock of [magicLink, social]) mock.mockReset().mockResolvedValue({ error: null });
  body = document.body.appendChild(document.createElement("div"));
  root = createRoot(body);
});
afterEach(async () => {
  await act(async () => root.unmount());
  body.remove();
});

const open = (more: { problem?: string; typing?: boolean } = {}) => act(async () => root.render(createElement(SignInView, { open: true, google: true, back: "/match?a=1", problem: null, ...more })));
const field = () => body.querySelector<HTMLInputElement>("#email")!;
const [main, google] = [() => body.querySelectorAll("form button")[0] as HTMLButtonElement, () => body.querySelectorAll("form button")[1] as HTMLButtonElement];
const says = () => main().querySelector("span:not([aria-hidden])")!.textContent;
const title = () => body.querySelector("h2 span:not([aria-hidden])")!.textContent;
const problem = () => body.querySelector("#sign-in-error")?.textContent;
const press = (key: HTMLButtonElement) => act(async () => key.click());
async function type(email: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), email);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("one button opens the field, sends the link and leads back to the field, with the focus where the next step is", async () => {
  await open();
  const button = main();
  expect(field().closest("[inert]")).not.toBeNull();
  await press(button);
  expect(magicLink).not.toHaveBeenCalled();
  expect(field().closest("[inert]")).toBeNull();
  expect(document.activeElement).toBe(field());

  await type("ada@exa");
  expect(body.textContent).not.toContain("ada"); // a recording would hold half an address
  await type("ada@example.com");
  await press(button);
  expect(magicLink.mock.calls).toEqual([[{ email: "ada@example.com", callbackURL: "/match?a=1" }]]);
  expect(document.activeElement?.textContent).toBe("Check ada@example.com for a link. It expires in 15 minutes.");
  expect(field().closest("[inert]")).not.toBeNull();
  expect(title()).toBe("Link sent");

  await press(button);
  expect(title()).toBe("Sign in");
  expect(main()).toBe(button);
  expect(says()).toBe("Email me a link");
  expect(document.activeElement).toBe(field());
  expect(field().value).toBe("ada@example.com");
  expect(magicLink).toHaveBeenCalledTimes(1);
});

test("a double press opens the field and sends nothing, also with an address in it", async () => {
  await open();
  await press(main());
  await type("ada@example.com");
  await press(main());
  await press(main()); // "Use a different email"
  main().focus(); // as a browser does on a press
  await press(main());
  expect(document.activeElement).toBe(field());
  expect(magicLink).toHaveBeenCalledTimes(1);
  expect(says()).toBe("Email me a link");

  vi.spyOn(performance, "now").mockReturnValue(performance.now() + 1000); // what a press gets its time from
  await press(main());
  expect(magicLink).toHaveBeenCalledTimes(2);
  vi.restoreAllMocks();
});

test("while the link is being sent both keys do nothing, and keep the focus", async () => {
  magicLink.mockReturnValue(new Promise(() => {}));
  await open({ typing: true });
  await type("ada@example.com");
  await press(main());
  await press(main());
  await press(google());
  expect(magicLink).toHaveBeenCalledTimes(1);
  expect(social).not.toHaveBeenCalled();
  for (const key of [main(), google()]) expect([key.getAttribute("aria-disabled"), key.disabled]).toEqual(["true", false]); // a browser takes the focus from a disabled one
});

test.each([
  [429, /Too many tries/],
  [500, /Check the address/],
])("a link that wasn't sent, with status %i, says why and keeps the field", async (status, message) => {
  magicLink.mockResolvedValue({ error: { status } });
  await open({ typing: true });
  await type("ada@example.com");
  await press(main());
  expect(problem()).toMatch(message);
  expect(says()).toBe("Email me a link");
  expect(field().closest("[inert]")).toBeNull();
});

test("Google gets the page to come back to, also once a link was sent, and says so when it doesn't start", async () => {
  await open({ typing: true, problem: "That link has expired. Send yourself a new one." });
  expect(problem()).toContain("expired");
  await type("ada@example.com");
  await press(main());
  social.mockResolvedValue({ error: {} });
  await press(google());
  expect(social).toHaveBeenCalledWith({ provider: "google", callbackURL: "/match?a=1", errorCallbackURL: "/sign-in?error=google&next=%2Fmatch%3Fa%3D1" });
  expect(problem()).toContain("Google sign-in didn't start");
  expect(says()).toBe("Use a different email");
});
