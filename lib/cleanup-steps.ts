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
  /** Steps that must be on. "size=grid|bent" is the size step with one of those choices. */
  needs?: string[];
  numbers?: NumberBox[];
};
/** The size step: one of several ways instead of a switch. */
type SizeStep = { label: string; options: { name: string; label: string; about: string; kinds?: Mode[] }[]; inside: { label: string }; numbers: [NumberBox]; preset: Record<Exclude<Preset, "standard">, string> };
/** A switch per step, the steps' numbers, the size step's choice, and inside: whether a resize fits the canvas instead of a number of rows. */
export type Settings = Record<string, boolean | number | string>;

export const PRESETS = { raw: "Raw", light: "Light", full: "Full", standard: "Standard" };
export type Preset = keyof typeof PRESETS;
export const PRESET_NAMES = Object.keys(PRESETS) as Preset[];

// TypeScript reads a JSON array of numbers as number[], and the lists of names as string[].
const STEPS = list.steps.filter(({ name }) => name !== "size") as unknown as Step[];
export const SIZE = list.steps.find(({ name }) => name === "size") as unknown as SizeStep;

/** The steps with a switch. The size step runs right after the background. */
export const stepsOf = (kind: Mode) => STEPS.filter(({ kinds }) => !kinds || kinds.includes(kind));

export const sizesOf = (kind: Mode) => SIZE.options.filter(({ kinds }) => !kinds || kinds.includes(kind));

/** Whether the size step has a target size: a plain resize, not a grid or none. */
export const hasTarget = ({ size }: Settings) => size !== "none" && size !== "grid" && size !== "bent";

export function presetSettings(preset: Preset, kind: Mode): Settings {
  if (preset === "standard") return filledIn<boolean | number | string>(list.standard[kind], kind);
  const steps = stepsOf(kind);
  return Object.fromEntries([
    ["size", SIZE.preset[preset]],
    ["inside", true],
    ["rows", SIZE.numbers[0][kind][1]],
    ...steps.map(({ name, presets }) => [name, presets.includes(preset)]),
    ...steps.flatMap(({ numbers = [] }) => numbers.map((number) => [number.name, number[kind][1]])),
  ]);
}

/** The label of the first thing this step needs that isn't on, or whose own needs aren't. */
export function missing(step: Step, settings: Settings, kind: Mode): string | undefined {
  for (const need of step.needs ?? []) {
    const [name, values] = need.split("=");
    if (values) {
      const any = values.split("|");
      if (!any.includes(settings[name] as string)) return SIZE.options.find((option) => option.name === any[0])!.label;
      continue;
    }
    const other = stepsOf(kind).find((one) => one.name === name)!;
    if (!settings[name] || missing(other, settings, kind)) return other.label;
  }
}

/** The steps that run and their numbers, as one line. Two settings with the same line give the same sprite. */
export function inWords(settings: Settings, kind: Mode): string {
  const running = stepsOf(kind)
    .filter((step) => settings[step.name] && !missing(step, settings, kind))
    .map(({ name, numbers = [] }) => [name, ...numbers.map((number) => `${number.name}=${settings[number.name]}`)].join(" "));
  const size = `size=${settings.size}${hasTarget(settings) ? (settings.inside ? " inside" : ` rows=${settings.rows}`) : ""}`;
  return [size, ...running].join(", ");
}

export const presetOf = (settings: Settings, kind: Mode) =>
  PRESET_NAMES.find((preset) => inWords(presetSettings(preset, kind), kind) === inWords(settings, kind));

/** With the Raw preset's value for whatever is missing: a page opened before a step was added doesn't have it. */
export const filledIn = <T>(settings: Record<string, T>, kind: Mode) => ({ ...presetSettings("raw", kind), ...settings });

/** The mix saved as favourite per sprite type, if any. */
export type Favourites = Partial<Record<Mode, Settings>>;

const UNKNOWN = "The page and the cleanup don't have the same steps. Reload the page.";

/** What a request sent, or what is wrong with it. */
export function readSettings(sent: unknown, kind: Mode): Settings | string {
  if (typeof sent !== "object" || !sent) return UNKNOWN;
  const given = filledIn(sent as Record<string, unknown>, kind);
  const size = sizesOf(kind).find(({ name }) => name === given.size)?.name;
  if (!size || typeof given.inside !== "boolean") return UNKNOWN;
  const settings: Settings = { size, inside: given.inside };
  for (const { name } of stepsOf(kind)) {
    const on = given[name];
    if (typeof on !== "boolean") return UNKNOWN;
    settings[name] = on;
  }
  for (const number of [...SIZE.numbers, ...stepsOf(kind).flatMap(({ numbers = [] }) => numbers)]) {
    const value = given[number.name];
    const [least, , most] = number[kind];
    if (!Number.isInteger(value) || (value as number) < least || (value as number) > most) return `"${number.label}" takes a whole number from ${least} to ${most}.`;
    settings[number.name] = value as number;
  }
  return settings;
}
