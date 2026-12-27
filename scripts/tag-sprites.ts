// Asks Jev the trait questions about every reference sprite and writes lib/sprite-traits.json. Run it
// again when lib/questions.ts changes. It costs about half a cent.
//
//   vercel env run -e development -- node scripts/tag-sprites.ts
import { readFileSync, writeFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { QUESTIONS, toLikely } from "../lib/questions.ts";

const sql = neon(process.env.DATABASE_URL!);
const rows = await sql.query("select id, translate(encode(enlarged, 'base64'), E'\\n', '') as png from reference_sprites");
// Numbers in sheet order: 2.10 comes after 2.9.
const order = (id: string) => id.split(".").reduce((sum, part) => sum * 100 + Number(part), 0);
rows.sort((a, b) => order(a.id) - order(b.id));

const traits: Record<string, Record<string, Record<string, number>>> = {};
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
      questions: QUESTIONS,
    }),
  });
  if (!response.ok) throw new Error(`Jev answered ${response.status} for ${id}`);
  const { answers, usage } = await response.json();
  tokens += usage.input_tokens;
  traits[id] = Object.fromEntries(Object.keys(QUESTIONS).map((trait) => {
    const likely = Object.entries(toLikely(answers[trait])).filter(([, p]) => p >= 0.005);
    return [trait, Object.fromEntries(likely.map(([value, p]) => [value, Number(p.toFixed(2))]))];
  }));
}
for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map((row) => tag(row as Record<string, string>)));

const lines = rows.map(({ id }) => `${JSON.stringify(id)}: ${JSON.stringify(traits[id])}`);
writeFileSync("lib/sprite-traits.json", `{\n${lines.join(",\n")}\n}\n`);
console.log(`Tagged ${rows.length} sprites for ${tokens} input tokens.`);

// People and extras were also marked by eye, and those marks win. This shows where Jev differs.
const marks = JSON.parse(readFileSync("scripts/spike/style/marks.json", "utf8"));
for (const trait of ["people", "extras"])
  for (const { id } of rows) {
    const values = marks.trainer.tags[trait] as Record<string, string[]>;
    const eye = Object.keys(values).find((value) => values[value].includes(id)) ?? marks.default_tags[trait];
    const [jev, p] = Object.entries(traits[id][trait]).sort((a, b) => b[1] - a[1])[0];
    if (jev !== eye && !(jev === "bag" && eye === "none")) console.log(`${trait} ${id}: Jev says ${jev} (${p}), the mark says ${eye}`);
  }
