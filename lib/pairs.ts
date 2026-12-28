import { readdir } from "node:fs/promises";
import path from "node:path";
import { HERE } from "./generator";

/** One person in the row: their photo and the sprite made from it, as addresses. */
export type Pair = { photo: string; sprite: string; scale?: number };

/** Every sprite fills its canvas, so a crouching person would stand as tall as the others. */
const SCALES: Record<string, number> = { "04-crouch": 0.7 };

/** Undefined in production. PAIRS_FOLDER lies outside this repo: only the photos in `public/examples` may be public. */
const pairsFolder = () => (process.env.NODE_ENV === "production" ? undefined : process.env.PAIRS_FOLDER || undefined);

/** Whether /screens exists for this request. PHONE_HOST names this computer on a private network, such as a tailnet. */
export function screensOpen(headers: Headers): boolean {
  const host = headers.get("host") ?? "";
  return process.env.NODE_ENV !== "production" && (HERE.test(host) || (!!process.env.PHONE_HOST && host.replace(/:\d+$/, "") === process.env.PHONE_HOST));
}

/** The people of the home page's row. Only PAIRS_FOLDER fills it: without it the row is as in production. */
export const rowPairs = async (headers: Headers) => (pairsFolder() && screensOpen(headers) ? (await examplePairs()).pairs : []);

/** The people of the row and the stand-in for the visitor: a folder each, in order of name. Without PAIRS_FOLDER, the public examples. */
export async function examplePairs(): Promise<{ pairs: Pair[]; you: Pair }> {
  if (!pairsFolder()) return { pairs: ["jersey", "coat"].map(publicPair), you: publicPair("bob") };
  const names = (await readdir(pairsFolder()!)).filter((name) => /^\d\d-[a-z]+$/.test(name)).sort();
  return { pairs: names.map(pair), you: pair("you") };
}

const pair = (name: string): Pair => ({ photo: `/screens/pictures/${name}/photo.jpg`, sprite: `/screens/pictures/${name}/sprite.png`, scale: SCALES[name] });

const publicPair = (name: string): Pair => ({ photo: `/examples/${name}/photo.jpg`, sprite: `/examples/${name}/sprite.png` });

/** The file behind an address above, or null when it is not one of them. */
export const pairFile = (parts: string[]) =>
  pairsFolder() && /^(\d\d-[a-z]+|you)\/(photo\.jpg|sprite\.png)$/.test(parts.join("/")) ? path.join(/* turbopackIgnore: true */ pairsFolder()!, ...parts) : null;
