/** Every value of the look that /screens can tune. Sizes with a "Wide" twin switch at 48rem. Sprite sizes are whole numbers, which keeps their edges hard. */
export const LOOK = {
  people: 6,
  gap: 24,
  gapWide: 44,
  photo: 196,
  photoWide: 264,
  mini: 2,
  miniWide: 2,
  /** The visitor's sprite once it is done. The photo grows by the same factor, so no more of it is covered than before. */
  yours: 3,
  yoursWide: 3,
  /** How much of a sprite's figure stands before its photo, in percent. */
  overlap: 90,
  drop: 22,
  /** A border around every sprite like a cut-out sticker's, 1 to 3 of its pixels wide. */
  sticker: true,
  stickerWidth: 1,
  /** A hard shadow under the sprite, or under its sticker edge when that is on. */
  shadow: true,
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
  /** At night: the stars and their light, in percent. */
  stars: 33,
  starlight: 45,
  /** How many of them twinkle at any moment, at most. */
  twinkle: 2,
  /** The machine on the home page: how long the coin takes to turn, and how long the machine stays after a press before the waiting screen comes. */
  coinTurn: 900,
  spend: 1700,
};
export type Look = typeof LOOK;
