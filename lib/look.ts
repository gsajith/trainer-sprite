// Every value of the lineup's look that may change, in one place. /screens changes them live.

type Scheme = { wall: string; floor: string; ink: string; action: string; actionInk: string };
export type Colors = { light: Scheme; dark: Scheme };

/** Text sits on the wall and on the floor, and on the action color. lib/look.test.ts checks each pair against WCAG AA. */
export const COLORS = {
  Lavender: {
    light: { wall: "#dcd6f7", floor: "#b7abe8", ink: "#211747", action: "#211747", actionInk: "#ffffff" },
    dark: { wall: "#1b1533", floor: "#2d2454", ink: "#efeaff", action: "#d6caff", actionInk: "#1b1533" },
  },
  Mint: {
    light: { wall: "#d3efe2", floor: "#9fd6bf", ink: "#0d2f24", action: "#0d2f24", actionInk: "#ffffff" },
    dark: { wall: "#0c211a", floor: "#17392d", ink: "#e2f7ee", action: "#a5e6cb", actionInk: "#0c211a" },
  },
  Coral: {
    light: { wall: "#ffd9cf", floor: "#ffa48e", ink: "#3d120a", action: "#3d120a", actionInk: "#ffffff" },
    dark: { wall: "#2a110c", floor: "#4a1e15", ink: "#ffece7", action: "#ffb7a5", actionInk: "#2a110c" },
  },
  Plain: {
    light: { wall: "#ffffff", floor: "#e7e9ee", ink: "#14161b", action: "#14161b", actionInk: "#ffffff" },
    dark: { wall: "#101216", floor: "#22262e", ink: "#f3f4f6", action: "#f3f4f6", actionInk: "#101216" },
  },
} satisfies Record<string, Colors>;

/** Sizes with a "Wide" twin switch at 48rem. Sprite sizes are whole multiples of 80 pixels, which keeps their edges hard. */
export const LOOK = {
  people: 6,
  gap: 24,
  gapWide: 44,
  /** On a phone. "beside" shows one whole example next to the visitor's place, which moves to the middle once a drawing starts. */
  row: "beside" as "beside" | "middle" | "swipe",
  photo: 196,
  photoWide: 264,
  shape: "3 / 4" as "3 / 4" | "4 / 5" | "1 / 1",
  corner: 20,
  mini: 2,
  miniWide: 2,
  /** The visitor's sprite once it is done. The photo grows by the same factor, so no more of it is covered than before. */
  yours: 3,
  yoursWide: 3,
  side: "right" as "right" | "left",
  overlap: 90,
  drop: 22,
  /** A white border around every sprite, 1 to 3 of its pixels wide. */
  sticker: false,
  stickerWidth: 1,
  /** A hard shadow under the sprite, or under its sticker edge when that is on. */
  shadow: false,
  title: 44,
  titleWide: 68,
  waiting: "shuffle" as "shuffle" | "build" | "rain",
  tick: 140,
  loop: 4000,
  block: 4 as 4 | 5 | 8 | 10,
  blockColors: "photo" as "photo" | "colors",
  hop: true,
  hopTime: 2000,
  reveal: 650,
  /** The move from waiting to done: headline, the visitor's pair and the buttons become one block in the middle of the screen. */
  move: 700,
  moves: "eased" as "eased" | "stepped",
  /** From the headline to the visitor's photo. */
  under: 16,
  /** The others' photos, in percent, and their sprites in whole steps of their own. */
  others: 67,
  othersSprite: 1,
  othersSpriteWide: 2,
  /** From the visitor's photo to the next one. */
  away: 24,
  awayWide: 72,
  headline: "up" as "up" | "gone",
  fade: 75,
  primary: "download" as "download" | "another",
  /** Pixel look at night: the stars in percent of the first version, which had too many and too bright ones. */
  stars: 33,
  starlight: 45,
  /** How many of them twinkle at any moment, at most. */
  twinkle: 2,
  colors: COLORS.Lavender as Colors,
};
export type Look = typeof LOOK;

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

/** The three pairs that hold text. */
export const textPairs = (scheme: Scheme) => [
  { name: "Text on wall", ratio: contrast(scheme.ink, scheme.wall) },
  { name: "Text on floor", ratio: contrast(scheme.ink, scheme.floor) },
  { name: "Button text", ratio: contrast(scheme.actionInk, scheme.action) },
];
