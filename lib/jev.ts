// One call to TypeSafe's Jev classifier. Server only: it reads the key.
import type { Likely } from "./questions";
// With its extension, because scripts/tag-sprites.ts runs this file in plain Node.
import { SafeError } from "./safe-error.ts";

/** Carries the status only, never Jev's reply. */
export class JevError extends SafeError {
  readonly status: number;
  constructor(status: number) {
    super(`Jev answered ${status}`);
    this.status = status;
  }
}

/** Keeps only the error's kind. Its text can quote the key, a header or the reply, and so can its cause. */
function failed(error: unknown): never {
  const safe = new Error("The call to Jev failed");
  if (error instanceof Error) safe.name = error.name;
  throw safe;
}

/** The sides as fractions of the picture, from its top left corner. */
export type Box = { top: number; bottom: number; left: number; right: number };

export type Picture = { format: "jpeg" | "png"; base64: string };

export type Reply = {
  answers: Record<string, { probabilities: Likely } | { box: Box }>;
  usage: { input_tokens: number };
};

/** Asks questions about pictures. A choice question gets probabilities and a box question a box. Anywhere in the state or a question, a picture's name stands for the picture. */
export async function requestJev(
  pictures: Record<string, Picture>,
  state: Record<string, string>,
  questions: Record<string, object>,
): Promise<Reply> {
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
    signal: AbortSignal.timeout(10_000),
  }).catch(failed);
  if (!response.ok) throw new JevError(response.status);
  return response.json().catch(failed);
}

/** The same call for the answers alone. */
export async function callJev(...asked: Parameters<typeof requestJev>): Promise<Reply["answers"]> {
  return (await requestJev(...asked)).answers;
}

/** The same call for multiple choice questions alone. */
export async function askJev(...asked: Parameters<typeof callJev>): Promise<Record<string, Likely>> {
  const answers = (await callJev(...asked)) as Record<string, { probabilities: Likely }>;
  return Object.fromEntries(Object.entries(answers).map(([name, { probabilities }]) => [name, probabilities]));
}
