// The cleanup's steps, as scripts/spike/steps.json lists them for clean.py and for the /cleanup page.
import list from "@/scripts/spike/steps.json";
import type { Mode } from "./generate-api";

type Range = [least: number, usual: number, most: number];
type NumberBox = { name: string; label: string } & Record<Mode, Range>;
export type Step = {
  name: string;
  label: string;
  about: string;
  presets: string[];
  kinds?: Mode[];
  needs?: string[];
  numbers?: NumberBox[];
};
/** A switch per step and the steps' numbers, by name. */
export type Settings = Record<string, boolean | number>;

export const PRESETS = { raw: "Raw", light: "Light", full: "Full" };
export type Preset = keyof typeof PRESETS;

// TypeScript reads a JSON array of numbers as number[], and the lists of names as string[].
const STEPS = list.steps as unknown as Step[];

export const stepsOf = (kind: Mode) => STEPS.filter(({ kinds }) => !kinds || kinds.includes(kind));

export function presetSettings(preset: Preset, kind: Mode): Settings {
  const steps = stepsOf(kind);
  return Object.fromEntries([
    ...steps.map(({ name, presets }) => [name, presets.includes(preset)]),
    ...steps.flatMap(({ numbers = [] }) => numbers.map((number) => [number.name, number[kind][1]])),
  ]);
}

/** The first step this one needs that is off, or whose own needs are. */
export function missing(step: Step, settings: Settings, kind: Mode): Step | undefined {
  return stepsOf(kind).find((other) => step.needs?.includes(other.name) && (!settings[other.name] || missing(other, settings, kind)));
}

/** The switches that do something: on, with what they need on too. */
const running = (settings: Settings, kind: Mode) => stepsOf(kind).filter((step) => settings[step.name] && !missing(step, settings, kind));

/** The steps that run and their numbers, as one line. Two settings with the same line give the same sprite. */
export const inWords = (settings: Settings, kind: Mode) =>
  running(settings, kind)
    .map(({ name, numbers = [] }) => [name, ...numbers.map((number) => `${number.name}=${settings[number.name]}`)].join(" "))
    .join(", ") || "no steps";

export const presetOf = (settings: Settings, kind: Mode) =>
  (Object.keys(PRESETS) as Preset[]).find((preset) => inWords(presetSettings(preset, kind), kind) === inWords(settings, kind));

/** What a request sent, when it is a switch for every step and a number in range for every box. */
export function readSettings(sent: unknown, kind: Mode): Settings | null {
  if (typeof sent !== "object" || !sent) return null;
  const given = sent as Record<string, unknown>;
  const settings: Settings = {};
  for (const { name, numbers = [] } of stepsOf(kind)) {
    if (typeof given[name] !== "boolean") return null;
    settings[name] = given[name];
    for (const number of numbers) {
      const value = given[number.name];
      const [least, , most] = number[kind];
      if (!Number.isInteger(value) || (value as number) < least || (value as number) > most) return null;
      settings[number.name] = value as number;
    }
  }
  return settings;
}
