// The creatures a visitor can add as a buddy. They come from an open collection on another site, and the visitor's browser
// asks it directly. Only the setting CREATURE_SOURCE says which one.
import { whole } from "./png";

/** Where the collection's list is, and its pictures, with {id} in place of a creature's number. `others` are the pictures in the alternate color, where it has them, and `icon` is for the key that opens the list. */
export type CreatureSource = { list: string; pictures: string; others?: string; icon?: string };
/** `other` is the same creature in its alternate color. */
export type Creature = { id: string; name: string; other?: boolean };

/** The setting holds the addresses with a space between them, in this order. Without it there are no buddies. */
export function creatureSource(setting = process.env.CREATURE_SOURCE): CreatureSource | undefined {
  const [list, pictures, others, icon] = setting?.trim().split(/\s+/) ?? [];
  return list && pictures?.includes("{id}") ? { list, pictures, others, icon } : undefined;
}

export const pictureOf = ({ pictures, others }: CreatureSource, { id, other }: Creature) => ((other && others) || pictures).replace("{id}", id);

/** More than any collection has. A list without an end would hold up the page. */
const MOST = 5000;

const asked = new Map<string, Promise<Creature[]>>();
/** Every creature, from one request for as long as the page is open. After a failure the next call asks again. */
export function listCreatures({ list }: CreatureSource): Promise<Creature[]> {
  const known = asked.get(list);
  if (known) return known;
  const answer = ask(list);
  asked.set(list, answer);
  answer.catch(() => asked.delete(list));
  return answer;
}

async function ask(list: string): Promise<Creature[]> {
  // The collection learns nothing about the visitor that the request itself doesn't say.
  const answer = await fetch(list, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10_000) });
  if (!answer.ok) throw new Error(`the collection answered ${answer.status}`);
  const { results } = JSON.parse(new TextDecoder().decode(await whole(answer.body!, 1_000_000))) as { results: { name: unknown; url: unknown }[] };
  return results.slice(0, MOST).flatMap(({ name, url }) => {
    const id = short(url, 200) ? url.split("/").findLast(Boolean) : undefined; // each creature's own address ends in its number
    return id && /^\d+$/.test(id) && short(name, 100) ? [{ id, name: name.replaceAll("-", " ") }] : [];
  });
}

/** Real ones are far shorter. A very long one would take the page seconds to read. */
const short = (text: unknown, most: number): text is string => typeof text === "string" && text.length <= most;

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Those with every one of these words in their name, in the collection's order. */
export function search(creatures: Creature[], words: string): Creature[] {
  const parts = plain(words).split(" ");
  return creatures.filter(({ name }) => parts.every((part) => plain(name).includes(part)));
}
