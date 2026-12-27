// One call to TypeSafe's Jev classifier. Server only: it reads the key.
import { type Answers, QUESTIONS, type Trait } from "./match";

type Answer = { type: "noul"; noul: number } | { type: "choice"; probabilities: Record<string, number> };

export type Usage = { input_tokens: number; output_tokens: number };

/** Jev refused the photo itself, so sending it again won't help. */
export class PhotoRefused extends Error {}

/** Jev gets the photo in this one request. Errors carry the status only, never Jev's reply. */
export async function askJev(photo: Buffer, format: "jpeg" | "png"): Promise<{ answers: Answers; usage: Usage }> {
  const response = await fetch("https://api.typesafe.ai/v1/systemone", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.TYPESAFE_API_KEY}`,
      "Content-Type": "application/json",
      "TypeSafe-Danger-Zone-Images": "true",
    },
    body: JSON.stringify({
      // Photo input is a preview feature, so the version is pinned. jev-preview pointed here on 2026-12-27.
      model: "jev-1.16.0",
      state: { photo: "photo-1" },
      assets: { "photo-1": { type: "image", format, data_base64: photo.toString("base64") } },
      questions: QUESTIONS,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 400 || response.status === 413) throw new PhotoRefused(`Jev answered ${response.status}`);
  if (!response.ok) throw new Error(`Jev answered ${response.status}`);
  const { answers, usage } = (await response.json()) as { answers: Record<Trait, Answer>; usage: Usage };
  const likely = Object.entries(answers).map(([trait, answer]) => [
    trait,
    answer.type === "noul" ? { yes: answer.noul, no: 1 - answer.noul } : answer.probabilities,
  ]);
  return { answers: Object.fromEntries(likely) as Answers, usage };
}
