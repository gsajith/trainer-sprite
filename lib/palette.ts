// The site's colors, by day and at night.

export type Palette = Record<
  | "line" | "text" | "soft" | "paper" | "fold" | "skyLow" | "sky" | "skyHigh" | "cloud" | "leafLight" | "leaf" | "leafDark" | "leafDeep"
  | "sand" | "sandDark" | "coral" | "coralDark" | "onCoral" | "coin" | "onCoin" | "flower",
  string
>;

const DAY: Palette = {
  line: "#22284f",
  text: "#22284f",
  soft: "#4a5488",
  paper: "#fff6e0",
  fold: "#f2e3bf",
  skyLow: "#a6ddf0",
  sky: "#a6ddf0",
  skyHigh: "#7cc4e8",
  cloud: "#ffffff",
  leafLight: "#7bcb6a",
  leaf: "#7bcb6a",
  leafDark: "#2f7f4a",
  leafDeep: "#3c8f8a",
  sand: "#e8c98a",
  sandDark: "#9a6b3f",
  coral: "#c2374a",
  coralDark: "#8e2436",
  onCoral: "#fff6e0",
  coin: "#ffd24a",
  onCoin: "#22284f",
  flower: "#f7a8c4",
};

const NIGHT: Palette = {
  line: "#0c0e2a",
  text: "#f5f1ff",
  soft: "#b4b6e6",
  paper: "#2a2f66",
  fold: "#1b1f4b",
  skyLow: "#1b1f4b",
  sky: "#1b1f4b",
  skyHigh: "#12153a",
  cloud: "#2a2f66",
  leafLight: "#2e6b5e",
  leaf: "#2e6b5e",
  leafDark: "#1f4a4a",
  leafDeep: "#1f4a4a",
  sand: "#5b5a86",
  sandDark: "#2a2f66",
  coral: "#c2374a",
  coralDark: "#8e2436",
  onCoral: "#f5f1ff",
  coin: "#ffe27a",
  onCoin: "#12153a",
  flower: "#8fe0b0",
};

export const PALETTES = { day: DAY, night: NIGHT };

/** A color for CSS, which follows the page's day or night by itself. */
export const both = (name: keyof Palette) => `light-dark(${DAY[name]}, ${NIGHT[name]})`;

/** Every pair of colors that holds text. */
export const textPairs = (c: Palette) => [
  ...(["paper", "sky", "skyLow", "skyHigh"] as const).map((back) => ({ name: `Text on ${back}`, colors: [c.text, c[back]] as const })),
  { name: "Small text on the box", colors: [c.soft, c.paper] as const },
  { name: "Main button", colors: [c.onCoral, c.coral] as const },
  { name: "Second button", colors: [c.onCoin, c.coin] as const },
];

/** The contrast of two #rrggbb colors, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
