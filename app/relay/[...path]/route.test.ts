import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET, POST } from "./route";

const fetch = vi.fn(async (...sent: [string, RequestInit]) => (void sent, new Response('{"status":1}', { headers: { "Content-Type": "text/html", "Set-Cookie": "theirs=1" } })));
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_made_up");
  vi.stubGlobal("fetch", fetch);
  fetch.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ask = (path: string, init?: RequestInit) => {
  const handler = init?.method === "POST" ? POST : GET;
  return handler(new Request(`https://site.test/relay/${path}`, init), { params: Promise.resolve({ path: path.split("?")[0].split("/") }) });
};
const event = { method: "POST", body: "an event", headers: { "Content-Type": "text/plain", Cookie: "session=secret", Authorization: "Bearer secret", "X-Forwarded-For": "203.0.113.7", Referer: "https://site.test/sign-in/link?token=abc", Host: "site.test", Origin: "https://site.test" } };

test("an event goes to PostHog without cookies, the visitor's address or the page's", async () => {
  await ask("e?compression=gzip-js", event);
  const [address, sent] = fetch.mock.calls[0];
  expect(address).toBe("https://us.i.posthog.com/e/?compression=gzip-js");
  expect(new TextDecoder().decode(sent.body as ArrayBuffer)).toBe("an event");
  expect(sent.headers).toEqual({ "Content-Type": "text/plain" });
});

test("PostHog's answer can set no cookie and open as no page", async () => {
  const { headers } = await ask("array/phc_made_up/config");
  expect(fetch.mock.calls[0][0]).toBe("https://us-assets.i.posthog.com/array/phc_made_up/config");
  expect(Object.fromEntries(headers)).toEqual({ "content-type": "application/json", "x-content-type-options": "nosniff" });
});

test("the page hears the country that the host names, and nobody else hears of it", async () => {
  const where = async (country: string) => (await ask("country", { headers: { "x-vercel-ip-country": country, "x-forwarded-for": "203.0.113.7" } })).json();
  expect(await where("NZ")).toEqual({ country: "NZ" });
  for (const other of ["", "203.0.113.7", "nz<script>"]) expect(await where(other)).toEqual({});
  expect(fetch).not.toHaveBeenCalled();
});

test.each([["login"], ["array/another-key/config"], ["static/array.js"], ["api/projects", event], ["e/../login", event]])("%s isn't passed on", async (path, init?: RequestInit) => {
  expect((await ask(path, init)).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});

test.each(["https://elsewhere.test", "null", ""])("nothing is passed on from another page (%s)", async (origin) => {
  expect((await ask("e", { ...event, headers: { ...event.headers, Origin: origin } })).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});

test("without a key nothing is passed on", async () => {
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", undefined);
  for (const answer of [await ask("e", event), await ask("array/undefined/config"), await ask("country")]) expect(answer.status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});

test("when PostHog doesn't answer, the script hears so", async () => {
  fetch.mockRejectedValueOnce(new Error("no answer"));
  expect((await ask("s", event)).status).toBe(502);
});
