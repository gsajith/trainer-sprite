// The test flow behind the Match tab (issue 67): matched mannequin -> generated sprite, on the local
// dev server only. The pictures it needs and the results it saves are in the folder SPRITE_FOLDER
// names, outside this repo. scripts/spike/one_sprite.py does the paid part and writes the results.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { type Choice, type Expected, type Generated, LOCAL, type Mode, type Model, MODELS, MODES, type TestFlow } from "./generate-api";

/** Undefined means the test flow doesn't exist. Production has neither the variable nor this branch. */
export const spriteFolder = () => (process.env.NODE_ENV === "production" ? undefined : process.env.SPRITE_FOLDER || undefined);

export const HERE = /^(([\w-]+\.)*localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Whether what only the local dev server has exists for this request. Another site can point its own name at
 * this computer, and its pages then pass the origin check, so the request has to use this computer's name.
 */
export const onThisComputer = (headers: Headers) => !!spriteFolder() && HERE.test(headers.get("host") ?? "");

/** Whether another page sent it. Browsers say where a request comes from when it may change something. */
export const fromElsewhere = (headers: Headers) => URL.parse(headers.get("origin") ?? "")?.host !== headers.get("host");

const inFolder = (...parts: string[]) => path.join(/* turbopackIgnore: true */ spriteFolder()!, ...parts);
const photoFolder = (photo: Buffer) =>
  inFolder("generated", createHash("sha256").update(photo).digest("hex").slice(0, 16));

/** Null when there is no such file. */
async function read(file: string): Promise<Buffer | null> {
  return readFile(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
}

const png = async (file: string) => {
  const data = await read(file);
  return data && `data:image/png;base64,${data.toString("base64")}`;
};

/** The grey figure of a kept sprite, or of the overworld, by name. */
export async function mannequinPicture(name: string): Promise<string | null> {
  if (/^\d+\.\d+$/.test(name)) return png(inFolder("style/mannequins-all/kept", `${name}.png`));
  return /^overworld-\w+$/.test(name) ? png(inFolder("style/mannequins-v2", `${name}.png`)) : null;
}

/** Every saved result of a photo, newest first. */
export async function earlier(photo: Buffer): Promise<Generated[]> {
  const folder = photoFolder(photo);
  const names = await readdir(folder).catch(() => [] as string[]);
  const ids = names.filter((name) => /^\d{8}-.*\.json$/.test(name)).map((name) => name.slice(0, -5));
  return Promise.all(ids.sort().reverse().map((id) => load(folder, id)));
}

async function load(folder: string, id: string): Promise<Generated> {
  const saved = JSON.parse(await readFile(path.join(folder, `${id}.json`), "utf8")) as Generated;
  const [raw, sprite, grey] = await Promise.all([
    png(path.join(folder, `${id}-raw.png`)),
    png(path.join(folder, `${id}-sprite.png`)),
    mannequinPicture(saved.mannequin),
  ]);
  return { ...saved, raw: raw ?? "", sprite, mannequinPicture: grey };
}

/** The newest saved result of the same photo and choices. */
export async function cached(photo: Buffer, choice: Choice): Promise<Generated | undefined> {
  return (await earlier(photo)).find(
    ({ mode, model, mannequin, way }) =>
      mode === choice.mode && model === choice.model && mannequin === choice.mannequin && way === choice.way,
  );
}

// Billed on 2026-12-27 with the locked inputs, trait list included. Flare had no run with a mannequin:
// it bills like Sunburst. Each new bill replaces its number.
const FIRST_PRICES: Expected = {
  trainer: { "openai/gpt-image-2.6-sunburst": 0.075, "openai/gpt-image-2.6-flare": 0.075, "bytedance/seedream-5.5": 0.045 },
  overworld: { "openai/gpt-image-2.6-sunburst": 0.076, "openai/gpt-image-2.6-flare": 0.076, "bytedance/seedream-5.5": 0.045 },
};

/** The last known price of every model, and what today's pictures cost so far. */
export async function money(): Promise<Pick<TestFlow, "expected" | "spentToday">> {
  const today = new Date().toLocaleDateString("sv-SE"); // 2026-12-27, in local time like the script's
  const [prices, spent] = await Promise.all([
    read(inFolder("generated/calls/prices.json")),
    read(inFolder("generated/calls", today, "spent.json")),
  ]);
  const billed = prices ? (JSON.parse(prices.toString()) as Record<string, number>) : {};
  const expected = structuredClone(FIRST_PRICES);
  for (const mode of Object.keys(MODES) as Mode[])
    for (const model of Object.keys(MODELS) as Model[]) expected[mode][model] = billed[`${mode} ${model}`] ?? expected[mode][model];
  return { expected, spentToday: spent ? Number(spent.toString()) : 0 };
}

const UV = ["run", "--managed-python", "--python", "3.12"];

type Refused = { error: string; cost: number; busy?: boolean };

/** One run, paid unless it is the local model's. The script saves the photo itself, once it knows the folder is outside the repo. It outlives the request, so closing the page doesn't lose a paid picture. */
export async function generate(photo: Buffer, { mode, model, mannequin, way }: Choice): Promise<Generated | Refused> {
  const folder = photoFolder(photo);
  const args = ["--folder", spriteFolder()!, "--photo", path.basename(folder), "--mannequin", mannequin];
  const { PATH, HOME, AI_GATEWAY_TOKEN, VERCEL_OIDC_TOKEN, SPRITE_FAKE_PICTURE, LOCAL_SPRITE_COMMAND } = process.env;
  const env: Record<string, string | undefined> = { PATH, HOME };
  if (model === LOCAL) {
    if (SPRITE_FAKE_PICTURE) return { error: "SPRITE_FAKE_PICTURE is set, so the local model isn't asked.", cost: 0 };
    env.LOCAL_SPRITE_COMMAND = LOCAL_SPRITE_COMMAND;
    args.push("--way", way!);
  } else {
    env.AI_GATEWAY_TOKEN = AI_GATEWAY_TOKEN ?? VERCEL_OIDC_TOKEN;
    args.push("--type", mode, "--model", model);
    if (SPRITE_FAKE_PICTURE) args.push("--fake-picture", SPRITE_FAKE_PICTURE);
  }
  const script = `scripts/spike/${model === LOCAL ? "one_local" : "one_sprite"}.py`;
  const run = promisify(execFile)("uv", [...UV, script, ...args], { env: env as NodeJS.ProcessEnv });
  run.child.stdin!.on("error", () => {}); // the script ended before reading it, and its exit says why
  run.child.stdin!.end(photo);
  // Exit 1 with an answer: a call was billed more than was held for it. A crash gives no answer, and its error goes on.
  const { stdout } = await run.catch((error: { stdout?: string }) => {
    if (error.stdout?.trim().split("\n").at(-1)?.startsWith('{"error"')) return { stdout: error.stdout };
    throw error;
  });
  const said = JSON.parse(stdout.trim().split("\n").at(-1)!) as { id: string } | Refused;
  return "id" in said ? load(folder, said.id) : said;
}
