import { beforeEach, expect, test, vi } from "vitest";
import { type CreatureSource, creatureSource, listCreatures, pictureOf, search } from "./creatures";

const LIST = "https://creatures.test/list";
const [PICTURES, OTHERS, ICON] = ["https://creatures.test/{id}.png", "https://creatures.test/other/{id}.png", "https://creatures.test/icon.png"];
const answer = { results: [{ name: "mossy-pebble", url: "https://creatures.test/one/1/" }, { name: "sunny-acorn", url: "https://creatures.test/one/10007" }] };
const fetched = vi.fn<typeof fetch>();
let source: CreatureSource;
let run = 0;

beforeEach(() => {
  fetched.mockReset().mockImplementation(async () => Response.json(answer));
  vi.stubGlobal("fetch", fetched);
  source = { list: `${LIST}?${run++}`, pictures: PICTURES }; // each list is kept for as long as the page is open
});

test("the setting holds the addresses in order, and the last two can be left out", () => {
  expect(creatureSource(` ${LIST}  ${PICTURES}\n${OTHERS} ${ICON} `)).toEqual({ list: LIST, pictures: PICTURES, others: OTHERS, icon: ICON });
  expect(creatureSource(`${LIST} ${PICTURES}`)).toMatchObject({ list: LIST, pictures: PICTURES });
});

test.each(["", "  ", LIST, `${LIST} https://creatures.test/1.png`])("a setting like '%s' gives no collection", (setting) => {
  expect(creatureSource(setting)).toBeUndefined();
});

test("each creature has the name and the number that the collection gives it", async () => {
  expect(await listCreatures(source)).toEqual([{ id: "1", name: "mossy pebble" }, { id: "10007", name: "sunny acorn" }]);
});

test("the list is asked for once, and again only after a failure", async () => {
  fetched.mockRejectedValueOnce(new Error("no connection")).mockResolvedValueOnce(new Response("", { status: 500 }));
  await expect(listCreatures(source)).rejects.toThrow();
  await expect(listCreatures(source)).rejects.toThrow();
  expect(await Promise.all([listCreatures(source), listCreatures(source)])).toHaveLength(2);
  await listCreatures(source);
  expect(fetched).toHaveBeenCalledTimes(3);
});

test("the request for the list carries nothing about the visitor", async () => {
  await listCreatures(source);
  const [url, how] = fetched.mock.lastCall!;
  expect(url).toBe(source.list);
  expect(how).toEqual({ credentials: "omit", referrerPolicy: "no-referrer", signal: expect.any(AbortSignal) });
});

test("a search finds every word in any order, whatever the case and the accents", () => {
  const all = ["mossy pebble", "sunny acorn", "sleepy noodlé"].map((name, i) => ({ id: String(i), name }));
  const found = (words: string) => search(all, words).map(({ id }) => id).join("");
  expect(["", "peb MOSSY", "noodle", "Acórn", "s", "zzz"].map(found)).toEqual(["012", "0", "2", "1", "012", ""]);
});

test("the other color has a picture of its own where the collection has them", () => {
  const other = { id: "7", name: "tiny button", other: true };
  expect(pictureOf({ list: LIST, pictures: PICTURES, others: OTHERS }, other)).toBe("https://creatures.test/other/7.png");
  expect(pictureOf({ list: LIST, pictures: PICTURES }, other)).toBe("https://creatures.test/7.png");
});

test("a list that is far too long is cut, and one that is far too large is a failure", async () => {
  const many = (count: number, name: string) => async () => Response.json({ results: Array.from({ length: count }, (_, i) => ({ name, url: `/${i}/` })) });
  fetched.mockImplementationOnce(many(6000, "mossy-pebble"));
  expect(await listCreatures(source)).toHaveLength(5000);
  fetched.mockImplementationOnce(many(100, "mossy".repeat(2100)));
  await expect(listCreatures({ ...source, list: `${LIST}?large` })).rejects.toThrow("more than");
});

test("an entry whose name or address isn't a short text, or that has no number, is left out", async () => {
  const [name, url] = ["mossy-pebble", "/1/"];
  const odd = [{ name: "m".repeat(101), url }, { name, url: `/${"1".repeat(200)}` }, { name: 7, url }, { name, url: null }, { name, url: "/one/" }, {}];
  fetched.mockResolvedValue(Response.json({ results: [...odd, { name, url }] }));
  expect(await listCreatures(source)).toEqual([{ id: "1", name: "mossy pebble" }]);
});
