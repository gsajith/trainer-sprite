// Asks Jev the pose questions about every reference sprite and writes lib/sprite-poses.json. Run it
// again when they change in lib/questions.ts. It costs about half a cent.
//
//   vercel env run -e development -- node scripts/tag-sprites.ts
import { writeFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { type Likely, POSE_QUESTIONS } from "../lib/questions.ts";

const sql = neon(process.env.DATABASE_URL!);
const rows = await sql.query("select id, translate(encode(enlarged, 'base64'), E'\\n', '') as png from reference_sprites");
// Numbers in sheet order: 2.10 comes after 2.9.
const order = (id: string) => id.split(".").reduce((sum, part) => sum * 100 + Number(part), 0);
rows.sort((a, b) => order(a.id) - order(b.id));

const poses: Record<string, Record<string, Likely>> = {};
let tokens = 0;
async function tag({ id, png }: Record<string, string>) {
  const response = await fetch("https://api.typesafe.ai/v1/systemone", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.TYPESAFE_API_KEY}`,
      "Content-Type": "application/json",
      "TypeSafe-Danger-Zone-Images": "true",
    },
    body: JSON.stringify({
      model: "jev-1.16.0",
      state: { "pixel art sprite": "picture-sprite" },
      assets: { "picture-sprite": { type: "image", format: "png", data_base64: png } },
      questions: POSE_QUESTIONS,
    }),
  });
  if (!response.ok) throw new Error(`Jev answered ${response.status} for ${id}`);
  const { answers, usage } = await response.json();
  tokens += usage.input_tokens;
  poses[id] = Object.fromEntries(Object.keys(POSE_QUESTIONS).map((part) => {
    const likely = Object.entries((answers as Record<string, { probabilities: Likely }>)[part].probabilities).filter(([, p]) => p >= 0.005);
    return [part, Object.fromEntries(likely.map(([value, p]) => [value, Number(p.toFixed(2))]))];
  }));
}
for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map((row) => tag(row as Record<string, string>)));

const lines = rows.map(({ id }) => `${JSON.stringify(id)}: ${JSON.stringify(poses[id])}`);
writeFileSync("lib/sprite-poses.json", `{\n${lines.join(",\n")}\n}\n`);
console.log(`Tagged ${rows.length} sprites for ${tokens} input tokens.`);
