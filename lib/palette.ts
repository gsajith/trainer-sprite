// The site's colors, by day and at night.

export type Palette = Record<
  | "line" | "text" | "soft" | "paper" | "fold" | "skyLow" | "sky" | "skyHigh" | "cloud" | "leafLight" | "leaf" | "leafDark" | "leafDeep"
  | "sand" | "sandDark" | "coral" | "coralDark" | "coralLight" | "onCoral" | "coin" | "coinDark" | "onCoin"
  // The machine on the home page, its outline and shadow first. `lit` is the text on its red and dark parts, and `ink` the text on its light ones. `tile` is the coin slot of a phone, further from the machine's own shade than the wide `slot`. `gold` is the lower edge of its yellow letters.
  | "rim" | "ink" | "lit" | "body" | "pill" | "screen" | "well" | "frame" | "slot" | "slotRing" | "tile" | "tileRing" | "sign" | "signText" | "signGlow" | "buy" | "warn" | "fault" | "off" | "onOff" | "blocked" | "wrong" | "gold" | "link",
  string
>;

const DAY: Palette = {
  line: "#22284f",
  text: "#22284f",
  soft: "#4a5488",
  paper: "#fff6e0",
  fold: "#f2e3bf",
  skyLow: "#b4e6fc",
  sky: "#96dbfd",
  skyHigh: "#7bd0fd",
  cloud: "#ffffff",
  leafLight: "#7bcb6a",
  leaf: "#90d96c",
  leafDark: "#2f7f4a",
  leafDeep: "#3c8f8a",
  sand: "#e8c98a",
  sandDark: "#9a6b3f",
  coral: "#c2374a",
  coralDark: "#8e2436",
  coralLight: "#f0808c",
  onCoral: "#fff6e0",
  coin: "#ffd24a",
  coinDark: "#c9952b",
  onCoin: "#22284f",
  rim: "#131a3a",
  ink: "#131a3a",
  lit: "#ffffff",
  body: "#f3eedf",
  pill: "#fffaee",
  screen: "#20264a",
  well: "#161b38",
  frame: "#8fa2f0",
  slot: "#e2dccb",
  slotRing: "#b9b3a4",
  tile: "#c9bf9f",
  tileRing: "#a0967a",
  sign: "#0b0f24",
  signText: "#ddf1ff",
  signGlow: "#3c8dff",
  buy: "#ffd23f",
  warn: "#ffedae",
  fault: "#ffd9de",
  off: "#b9b3a4",
  onOff: "#3f3b31",
  blocked: "#cac5b6",
  wrong: "#8e2436",
  gold: "#b8741a",
  link: "#9cc0ff",
};

const NIGHT: Palette = {
  line: "#0c0e2a",
  text: "#f5f1ff",
  soft: "#b4b6e6",
  paper: "#2a2f66",
  fold: "#1b1f4b",
  skyLow: "#1f2856",
  sky: "#191f4a",
  skyHigh: "#14183e",
  cloud: "#2a2f66",
  leafLight: "#2e6b5e",
  leaf: "#30685d",
  leafDark: "#1f4a4a",
  leafDeep: "#1f4a4a",
  sand: "#5b5a86",
  sandDark: "#2a2f66",
  coral: "#c2374a",
  coralDark: "#8e2436",
  coralLight: "#f0808c",
  onCoral: "#f5f1ff",
  coin: "#ffe27a",
  coinDark: "#c79a3f",
  onCoin: "#12153a",
  rim: "#0c0e2a",
  ink: "#0c0e2a",
  lit: "#ffffff",
  body: "#4a4f8c",
  pill: "#f5f1ff",
  screen: "#161a3c",
  well: "#0e1130",
  frame: "#8fa2f0",
  slot: "#343974",
  slotRing: "#6f74b0",
  tile: "#262a5a",
  tileRing: "#6f74b0",
  sign: "#070918",
  signText: "#ddf1ff",
  signGlow: "#3c8dff",
  buy: "#ffe27a",
  warn: "#ffedae",
  fault: "#ffd9de",
  off: "#2a2f66",
  onOff: "#b4b6e6",
  blocked: "#2d326a",
  wrong: "#f0808c",
  gold: "#b8741a",
  link: "#9cc0ff",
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
  { name: "The machine's red keys and the logo", colors: [c.lit, c.coral] as const },
  { name: "The machine's screen", colors: [c.lit, c.screen] as const },
  { name: "The machine's sign", colors: [c.signText, c.sign] as const },
  { name: "The sign's question about coins", colors: [c.buy, c.sign] as const },
  { name: "Out of coins, on the machine's screen", colors: [c.buy, c.screen] as const },
  { name: "The line about coins there", colors: [c.link, c.screen] as const },
  { name: "The count", colors: [c.lit, c.rim] as const },
  { name: "The machine's light keys", colors: [c.ink, c.pill] as const },
  { name: "The buy key and a chosen one", colors: [c.ink, c.buy] as const },
  { name: "A warning", colors: [c.ink, c.warn] as const },
  { name: "The main key while it is off", colors: [c.onOff, c.off] as const },
  { name: "Why a key is blocked", colors: [c.wrong, c.blocked] as const },
  { name: "Text beside the slot", colors: [c.text, c.slot] as const },
  { name: "Text on the grass", colors: [c.text, c.leaf] as const },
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
