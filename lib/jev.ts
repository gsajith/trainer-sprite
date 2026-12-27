// One call to TypeSafe's Jev classifier. Server only: it reads the key.
import type { Likely } from "./questions";
import { SafeError } from "./safe-error";

/** Carries the status only, never Jev's reply. */
export class JevError extends SafeError {
  constructor(readonly status: number) {
    super(`Jev answered ${status}`);
  }
}

export type Picture = { format: "jpeg" | "png"; base64: string };

/** Asks multiple choice questions about pictures. Anywhere in the state or a question, a picture's name stands for the picture. */
export async function askJev(
  pictures: Record<string, Picture>,
  state: Record<string, string>,
  questions: Record<string, object>,
): Promise<{ answers: Record<string, Likely>; dollars: number }> {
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
      state,
      assets: Object.fromEntries(
        Object.entries(pictures).map(([name, { format, base64 }]) => [name, { type: "image", format, data_base64: base64 }]),
      ),
      questions,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new JevError(response.status);
  const { answers, usage } = (await response.json()) as {
    answers: Record<string, { probabilities: Likely }>;
    usage: { input_tokens: number };
  };
  return {
    answers: Object.fromEntries(Object.entries(answers).map(([name, { probabilities }]) => [name, probabilities])),
    dollars: usage.input_tokens * pricePerToken(new Date()),
  };
}

/** Listed at half price until the end of 2026. Output is free. */
const pricePerToken = (now: Date) => (now < new Date("2027-01-01T00:00:00Z") ? 0.021 : 0.042) / 1e6;
