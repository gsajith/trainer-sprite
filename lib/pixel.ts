// The colors of the pixel look: 16 for the day and the same 16 at night, like the sprites' own limit.

export type Palette = Record<
  "line" | "soft" | "paper" | "fold" | "skyLow" | "sky" | "skyHigh" | "cloud" | "leafLight" | "leaf" | "leafDark" | "leafDeep" | "sand" | "sandDark" | "coral" | "coralDark",
  string
>;

// Shadows turn toward blue and lights toward yellow, instead of going grey.
export const DAY: Palette = {
  line: "#232b57",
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
};

export const NIGHT: Palette = {
  line: "#0f1338",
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
};

/** The color of text: the outline by day, warm paper by night. */
export const textColor = (night: boolean) => (night ? "#fff3d9" : DAY.line);
/** The color of text on a coral button. */
export const buttonText = (night: boolean) => (night ? NIGHT.line : DAY.paper);
