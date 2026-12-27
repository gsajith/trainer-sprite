// Asks Jev the pose questions about every reference sprite and writes lib/sprite-poses.json. Run it
// again when they change in lib/questions.ts. It costs about half a cent.
//
//   vercel env run -e development -- node scripts/tag-sprites.ts
import { writeFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { requestJev } from "../lib/jev.ts";
import { type Likely, POSE_QUESTIONS } from "../lib/questions.ts";
import { SafeError } from "../lib/safe-error.ts";

// Other errors can quote a setting that was pasted in wrongly, so only their kind is logged.
const reason = (error: unknown) =>
  error instanceof SafeError ? error.message : error instanceof Error ? error.name : "unknown";

// Numbers in sheet order: 2.10 comes after 2.9.
const order = (id: string) => id.split(".").reduce((sum, part) => sum * 100 + Number(part), 0);

const poses: Record<string, Record<string, Likely>> = {};
let tokens = 0;
async function tag({ id, png }: Record<string, string>) {
  const { answers, usage } = await requestJev(
    { "picture-sprite": { format: "png", base64: png } },
    { "pixel art sprite": "picture-sprite" },
    POSE_QUESTIONS,
  );
  tokens += Number(usage.input_tokens); // printed below, so never text from the reply
  poses[id] = Object.fromEntries(Object.keys(POSE_QUESTIONS).map((part) => {
    const likely = Object.entries((answers as Record<string, { probabilities: Likely }>)[part].probabilities).filter(([, p]) => p >= 0.005);
    return [part, Object.fromEntries(likely.map(([value, p]) => [value, Number(p.toFixed(2))]))];
  }));
}

async function tagAll() {
  const sql = neon(process.env.DATABASE_URL!);
  const rows = await sql.query("select id, translate(encode(enlarged, 'base64'), E'\\n', '') as png from reference_sprites");
  rows.sort((a, b) => order(a.id) - order(b.id));

  const tagOrName = (row: Record<string, string>) =>
    tag(row).catch((error) => {
      throw new SafeError(`sprite ${row.id}: ${reason(error)}`);
    });
  for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map((row) => tagOrName(row as Record<string, string>)));

  const lines = rows.map(({ id }) => `${JSON.stringify(id)}: ${JSON.stringify(poses[id])}`);
  writeFileSync("lib/sprite-poses.json", `{\n${lines.join(",\n")}\n}\n`);
  console.log(`Tagged ${rows.length} sprites for ${tokens} input tokens.`);
}

try {
  await tagAll();
} catch (error) {
  console.error("tagging failed:", reason(error));
  process.exitCode = 1;
}
