import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Pair } from "./pairs";

/** The slots from left to right, by their folders in SPIN_FOLDER. The last one is the visitor's. */
export const LANDINGS = ["slot-1", "slot-2", "slot-3", "yours"] as const;

/** The photo that a reel's close crop comes from, and which part of it the crop is: where it starts and how wide it is, in parts of the whole. */
export type Whole = { photo: string; left: number; top: number; width: number };
type Landing = Pair & { whole?: Whole };

/** What the spin on /screens shows beside the public examples. A slot without a pair yet is null. One that passes by with a public example's name takes its place, such as `reel-coat` with a closer crop. */
export type SpinPairs = { landings: (Landing | null)[]; passing: (Pair & { name: string })[]; problems: string[] };

/** Undefined in production. Like PAIRS_FOLDER it lies outside this repo, because its photos are private. */
const folder = () => (process.env.NODE_ENV === "production" ? undefined : process.env.SPIN_FOLDER || undefined);

/** The pairs the reels stop on, and from the folders named `reel-…` those that only pass by. `set` is the number of another set of slots, such as 2 for those in the folder `set-2`. */
export async function spinPairs(set?: string): Promise<SpinPairs> {
  const root = folder();
  if (!root) return { landings: LANDINGS.map(() => null), passing: [], problems: ["SPIN_FOLDER isn't set"] };
  const problems: string[] = [];
  const slots = set && /^\d+$/.test(set) ? `set-${set}` : "";
  const list = (at: string) => readdir(path.join(/* turbopackIgnore: true */ root, at)).catch(() => (problems.push(`${at || root} isn't there`), [] as string[]));
  const [names, places] = await Promise.all([list(""), slots ? list(slots) : undefined]);
  const read = (name: string) => pair(path.join(/* turbopackIgnore: true */ root, name)).catch((error: Error) => (problems.push(`${name}: ${error.message}`), null));
  const [landings, passing] = await Promise.all([
    Promise.all(LANDINGS.map((name) => ((places ?? names).includes(name) ? read(path.join(slots, name)) : null))),
    Promise.all(
      names.filter((name) => name.startsWith("reel-")).sort().map(async (folder) => {
        const one = await read(folder);
        return one && { ...one, name: folder.slice("reel-".length) };
      }),
    ),
  ]);
  return { landings, passing: passing.filter((one) => one !== null), problems };
}

async function pair(at: string): Promise<Landing> {
  const files = (await readdir(at)).sort(); // so a photo.jpg, the crop for the reel, goes before the whole photo.png
  const named = (name: string) => files.find((file) => path.parse(file).name.toLowerCase() === name);
  const [photo, sprite] = [named("photo"), named("sprite")];
  if (!photo || !sprite) throw new Error(`no ${photo ? "sprite.png" : "photo.jpg"} yet`);
  const drawn = await readFile(path.join(/* turbopackIgnore: true */ at, sprite));
  const { width, height, format } = await sharp(drawn).metadata();
  if (format !== "png" || width > 96 || height > 96) throw new Error(`the sprite is ${width} x ${height} ${format}, and has to be the 80 x 80 png`);
  const small = async (file: string, height: number) => {
    const made = await sharp(await readFile(path.join(/* turbopackIgnore: true */ at, file))).rotate().resize({ height, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    return `data:image/jpeg;base64,${made.toString("base64")}`;
  };
  // A crop.json says that photo.jpg is a part of photo.png, and which.
  const crop = files.includes("crop.json") ? (JSON.parse(await readFile(path.join(/* turbopackIgnore: true */ at, "crop.json"), "utf8")) as Omit<Whole, "photo">) : undefined;
  return {
    photo: await small(photo, 900), // straight from a camera it would be too large to scroll smoothly
    sprite: `data:image/png;base64,${drawn.toString("base64")}`,
    ...(crop && { whole: { ...crop, photo: await small("photo.png", 1600) } }),
  };
}
