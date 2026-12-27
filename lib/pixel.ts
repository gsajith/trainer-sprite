// The colors of the pixel look, by day and at night. /screens can switch between the sets.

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

const FIRST_DAY: Palette = {
  line: "#232b57",
  text: "#232b57",
  soft: "#4d5788",
  paper: "#fff7e3",
  fold: "#f2dcb4",
  skyLow: "#d3f1f2",
  sky: "#a5e0ee",
  skyHigh: "#7cc8e8",
  cloud: "#fffdf4",
  leafLight: "#b5e07a",
  leaf: "#83c964",
  leafDark: "#4fa267",
  leafDeep: "#35796b",
  sand: "#f3d391",
  sandDark: "#d5a069",
  coral: "#c5394b",
  coralDark: "#8f2a50",
  onCoral: "#fff7e3",
  coin: "#f3d391",
  onCoin: "#232b57",
  flower: "#c5394b",
};

const FIRST_NIGHT: Palette = {
  line: "#0f1338",
  text: "#fff3d9",
  soft: "#b9bdf0",
  paper: "#2f3570",
  fold: "#454c92",
  skyLow: "#4b4f9e",
  sky: "#33387d",
  skyHigh: "#232760",
  cloud: "#5c62b4",
  leafLight: "#5aa08a",
  leaf: "#3d7f7a",
  leafDark: "#2b6069",
  leafDeep: "#1e4557",
  sand: "#a893ae",
  sandDark: "#77688f",
  coral: "#ff9a86",
  coralDark: "#b4557a",
  onCoral: "#0f1338",
  coin: "#ffe9a3",
  onCoin: "#0f1338",
  flower: "#ff9a86",
};

export const PALETTES = { new: { day: DAY, night: NIGHT }, first: { day: FIRST_DAY, night: FIRST_NIGHT } };
export type PaletteName = keyof typeof PALETTES;

/** Every pair of colors that holds text. */
export const pixelTextPairs = (c: Palette) => [
  ...(["paper", "sky", "skyLow", "skyHigh"] as const).map((back) => ({ name: `Text on ${back}`, colors: [c.text, c[back]] as const })),
  { name: "Small text on the box", colors: [c.soft, c.paper] as const },
  { name: "Main button", colors: [c.onCoral, c.coral] as const },
  { name: "Second button", colors: [c.onCoin, c.coin] as const },
];
