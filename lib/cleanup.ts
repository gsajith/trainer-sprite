// The saved raw pictures behind /cleanup, and the script that cleans one with the chosen steps
// (issue 74). It works in the folder SPRITE_FOLDER names, outside this repo, and calls no model.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Cleaned, RawPicture } from "./cleanup-api";
import { type Favourites, inWords, readSettings, type Settings } from "./cleanup-steps";
import { type Mode, MODES } from "./generate-api";
import { spriteFolder } from "./generator";

const inFolder = (...parts: string[]) => path.join(/* turbopackIgnore: true */ spriteFolder()!, ...parts);
const names = (folder: string) => readdir(folder).catch(() => [] as string[]);
export const isMode = (kind: string): kind is Mode => Object.hasOwn(MODES, kind);

const OWN_RUNS = "Match page";
const RUNS = /^(model-test-.+|issue-46-cleanup)$/;

type Dated = { picture: RawPicture; time: number };

/** Every raw picture on disk now, newest first, with the Match page's own on top. Read anew each time, so a sprite made a moment ago is there. */
export async function rawPictures(): Promise<RawPicture[]> {
  const [photos, folders] = await Promise.all([names(inFolder("generated")), names(inFolder())]);
  const own = (await Promise.all(photos.map(ownRun))).flat();
  const runs = await Promise.all(folders.filter((name) => RUNS.test(name)).map(testRun));
  const newestFirst = (all: Dated[]) => all.sort((a, b) => b.time - a.time || a.picture.id.localeCompare(b.picture.id));
  const groups = runs.filter((run) => run.length).map(newestFirst);
  groups.sort((a, b) => b[0].time - a[0].time);
  return [newestFirst(own), ...groups].flat().map(({ picture }) => picture);
}

/** The results of one photo, as scripts/spike/one_sprite.py saves them. */
async function ownRun(photo: string): Promise<Dated[]> {
  const files = await names(inFolder("generated", photo));
  const ids = files.filter((name) => /^\d{8}-.*-raw\.png$/.test(name)).map((name) => name.slice(0, -"-raw.png".length));
  const found = await Promise.all(
    ids.map(async (id) => {
      // None yet for a result that is being written, and none ever for one whose run was stopped.
      type Saved = { mode: Mode; model: string; time: string };
      const saved = await readFile(inFolder("generated", photo, `${id}.json`), "utf8").then((text) => JSON.parse(text) as Saved).catch(() => null);
      if (!saved) return [];
      const time = Date.parse(saved.time);
      const when = new Date(time).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      return [{ time, picture: { id: `generated/${photo}/${id}-raw`, run: OWN_RUNS, kind: saved.mode, model: saved.model.split("/").at(-1)!, name: when } }];
    }),
  );
  return found.flat();
}

/** The pictures of one model test, named photo_model_type_try.png. */
async function testRun(run: string): Promise<Dated[]> {
  const found = await Promise.all(
    (await names(inFolder(run, "raw"))).map(async (file) => {
      const [, photo, model, kind, n] = /^([^_]+)_([^_]+)_([^_]+)_(\d+)\.png$/.exec(file) ?? [];
      if (!kind || !isMode(kind)) return [];
      const time = (await stat(inFolder(run, "raw", file))).mtimeMs;
      return [{ time, picture: { id: `${run}/raw/${file.slice(0, -4)}`, run, kind, model, name: `Photo ${photo}, try ${n}` } }];
    }),
  );
  return found.flat();
}

/** Only an id from the list above names a file, so a request can't reach any other. */
export const findPicture = async (id: string) => (await rawPictures()).find((picture) => picture.id === id);

export const rawFile = (picture: RawPicture) => inFolder(`${picture.id}.png`);

const favouriteFile = (kind: Mode) => inFolder(`cleanup-favourite-${kind}.json`);

export const saveFavourite = (kind: Mode, settings: Settings) => writeFile(favouriteFile(kind), JSON.stringify(settings));

/** The saved favourite of each sprite type. One that can't be read counts as none. */
export async function favourites(): Promise<Favourites> {
  const found: Favourites = {};
  for (const kind of Object.keys(MODES) as Mode[]) {
    const saved = await readFile(favouriteFile(kind), "utf8").then((text) => readSettings(JSON.parse(text), kind)).catch(() => "none");
    if (typeof saved !== "string") found[kind] = saved;
  }
  return found;
}

const SCRIPTS = path.join(process.cwd(), "scripts/spike");

/** Changes with the scripts, so an edited step isn't answered from an old result. */
async function scriptsVersion() {
  const files = (await readdir(SCRIPTS)).filter((name) => /\.(py|json)$/.test(name)).sort();
  return Promise.all(files.map(async (name) => `${name} ${(await stat(path.join(SCRIPTS, name))).mtimeMs}`));
}

/** The picture after these steps. Kept outside the repo, by picture, steps and script version. */
export async function cleaned(picture: RawPicture, settings: Settings, signal: AbortSignal): Promise<Cleaned> {
  const { mtimeMs } = await stat(rawFile(picture));
  const key = JSON.stringify([picture.id, mtimeMs, inWords(settings, picture.kind), await scriptsVersion()]);
  const folder = inFolder("cleanup-cache", createHash("sha256").update(key).digest("hex").slice(0, 24));
  const load = async (): Promise<Cleaned> => {
    const found = JSON.parse(await readFile(path.join(folder, "found.json"), "utf8"));
    const sprite = await readFile(path.join(folder, "sprite.png"));
    return { ...found, sprite: `data:image/png;base64,${sprite.toString("base64")}` };
  };
  const kept = await load().catch(() => null);
  if (kept) return kept;
  const args = ["--raw", rawFile(picture), "--type", picture.kind, "--settings", JSON.stringify(settings), "--out", folder];
  const { PATH, HOME } = process.env;
  await promisify(execFile)("uv", ["run", "--managed-python", "--python", "3.12", path.join(SCRIPTS, "one_cleanup.py"), ...args], {
    env: { PATH, HOME } as unknown as NodeJS.ProcessEnv,
    signal,
  });
  return load();
}
