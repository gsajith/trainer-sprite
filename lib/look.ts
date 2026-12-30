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
  /** The same for a group's sprite. Four adults at 2 fill the narrowest phone. */
  groupYours: 2,
  groupYoursWide: 3,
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
  /** The machine on the home page: how long its coin takes to turn. */
  coinTurn: 900,
  /** From the press to the sprite, in milliseconds from the press: the sign shows the bar and the examples start to flip, then the machine starts to grow. */
  signAt: 500,
  growAt: 1000,
  /** How long one example flips, how much later the next one starts, and how long the machine grows. */
  flip: 400,
  flipGap: 100,
  grow: 600,
  /** The usual wait for a sprite, in seconds. The bar on the sign fills in this time. */
  usual: 22,
  /** The sprite is there: its pixels fall into the box, all of them in `fall` and one of them in `pixelDrop`, the lower rows first unless they are mixed, in percent. The sprite takes `fallSize` percent of the box and stands there for `rest`. */
  fall: 1700,
  pixelDrop: 225,
  scatter: 30,
  fallSize: 94,
  rest: 150,
  /** Then it travels to its place on the picture, on a way that rises by `lift` pixels in its middle. */
  travel: 700,
  lift: 24,
  /** The controls slide in one after the other, the first one so much after the travel starts. */
  controlsAt: 575,
  stagger: 60,
  control: 420,
  /** The site's name over the finished sprite's machine is small and flat: how tall, and how much room there is under it. `/screens` can show it on every screen of the machine. */
  header: 36,
  headerWide: 48,
  headerGap: 6,
  headerOn: "finished" as "finished" | "everywhere",
  /** Left alone for so long, the sprite on the finished screen jiggles, and again this long after the start of the one before. */
  jiggleAfter: 3000,
  jiggleEvery: 5000,
  jiggles: 3,
  /** One of them: how long it takes, how high its first hop is in the sprite's own pixels, and how many hops it has. */
  jiggleTime: 725,
  jiggleHeight: 10,
  jiggleHops: 2,
  /** With reduced motion, and on the way back: the box and the keys go and come in this time, and after a pause the rest fades in. */
  swap: 500,
  optionsAt: 300,
  options: 400,
  /** On the way back every part takes this much of its time, in percent. */
  back: 65,
  /** Out of coins: how long one tile takes to flip away and how much later the next one starts, on the way there and back. */
  tileFlip: 420,
  tileGap: 170,
  backGap: 170,
  /** Then the chest pops up in this time, and the words and the link follow so much after its start. */
  chestPop: 660,
  wordsAt: 250,
  linkAt: 490,
};
export type Look = typeof LOOK;
