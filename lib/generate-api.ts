// What the test flow's page and route agree on (issue 67). It runs on the local dev server only.
import WAYS from "@/scripts/spike/ways.json";

export const MODES = { trainer: "Trainer sprite", overworld: "Overworld sprite" };
export type Mode = keyof typeof MODES;

export const MODELS = {
  "openai/gpt-image-2.6-sunburst": "GPT Image Sunburst",
  "openai/gpt-image-2.6-flare": "GPT Image Flare",
  "bytedance/seedream-5.5": "Seedream",
};
export type Model = keyof typeof MODELS;

/** The open model on the owner's own computer (issue 77). It draws trainers only, beside the hosted one, for free. */
export const LOCAL = "local";
export type AnyModel = Model | typeof LOCAL;
export const nameOf = (model: AnyModel) => (model === LOCAL ? "Local model" : MODELS[model]);

/**
 * How the photo reaches the local model, and what the drawing starts from: the mannequin named in start, or
 * the matched one. The letters are those of the strips it was picked from.
 */
export { WAYS };
export type Way = keyof typeof WAYS;
export const DEFAULT_WAY: Way = "K";

/** The locked model of each mode. */
export const DEFAULT_MODEL: Record<Mode, Model> = {
  trainer: "openai/gpt-image-2.6-sunburst",
  overworld: "bytedance/seedream-5.5",
};

/** Every overworld sprite uses this one, whatever the match. */
export const OVERWORLD_MANNEQUIN = "overworld-1A";

export type Choice = { mode: Mode; model: AnyModel; mannequin: string; /** The local model's only. */ way?: Way };

/** One saved picture. The pictures are data URLs, and dollars are what it was billed. */
export type Generated = Choice & {
  id: string;
  cost: number;
  /** False when the gateway named no price, so cost is the most it could be. */
  billed: boolean;
  seconds: number;
  time: string;
  /** What went wrong after the picture came back, if anything. */
  problem: string | null;
  /** The edges of the raw picture that the figure reaches. Results from before issue 89 have none. */
  edges?: string[];
  raw: string;
  sprite: string | null;
  mannequinPicture: string | null;
};

/** What to say beside a raw picture whose figure reaches an edge. */
export const edgeNote = (edges: string[] = []) =>
  edges.length ? `The figure reaches the ${new Intl.ListFormat("en").format(edges)} edge${edges.length > 1 ? "s" : ""}, so part of it may be cut off.` : "";

export type Expected = Record<Mode, Record<Model, number>>;
/** What a match adds while the test flow is on. Earlier results are newest first. */
export type TestFlow = { earlier: Generated[]; spentToday: number; expected: Expected };

export type GenerateReply =
  | { result: Generated; cached: boolean; spentToday: number; expected: Expected }
  /** The cost is null when nobody knows it: the run crashed. */
  | { error: string; cost: number | null; spentToday?: number; /** Another try in a while may work. */ busy?: boolean };
