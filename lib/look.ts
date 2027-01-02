/** Every value of the look that /screens can tune. Sizes with a "Wide" twin switch at 48rem. Sprite sizes are whole numbers, which keeps their edges hard. */
export const LOOK = {
  people: 6,
  gap: 24,
  gapWide: 44,
  photo: 196,
  photoWide: 264,
  mini: 2,
  miniWide: 2,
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
  /** The machine on the home page: how long its coin takes to turn. */
  coinTurn: 900,
  /** From the press of "Make my sprite" until the coin starts to move, in milliseconds. It never waits for the check of the photo, and everything after it keeps its distance to the coin. */
  coinAt: 600,
  /** From there on, in milliseconds from the coin's start: the sign shows the bar and the examples start to flip, then the machine starts to grow. */
  signAt: 120,
  growAt: 820,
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
  /** The site's name over the finished sprite's machine is small and flat: how tall, and how much room there is under it. Only in a window too short for the full one (machine.module.css). */
  header: 36,
  headerWide: 48,
  headerGap: 6,
  /** Left alone for so long, the sprite on the finished screen jiggles, and again this long after the start of the one before. */
  jiggleAfter: 3000,
  jiggleEvery: 5000,
  jiggles: 3,
  /** One of them: how long it takes, how high its first hop is in the sprite's own pixels, and how many hops it has. */
  jiggleTime: 725,
  jiggleHeight: 10,
  jiggleHops: 2,
  /** With reduced motion, and on the way back: the box and the keys go and come in this time. With reduced motion the rest fades in after a pause. */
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
