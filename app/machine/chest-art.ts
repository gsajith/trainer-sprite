// The treasure chest, drawn cell by cell from shapes, and the way a coin flies out of it. The shapes are in units of
// a picture 982 wide, and every cell takes the color of the last shape that covers its middle.

/** The chest is CHEST cells. The canvas has room around it for coins in the air. */
export const CHEST = { width: 125, height: 102 };
export const ROOM = { side: 12, top: 40, bottom: 4 };
export const CANVAS = { width: CHEST.width + 2 * ROOM.side, height: CHEST.height + ROOM.top + ROOM.bottom };
const UNIT = 982 / CHEST.width;
const DROP = 3; // cells of air above the picture, which is a little less tall than the chest's box

type Color = string | ((x: number, y: number) => string);
type Inside = (x: number, y: number) => boolean;

const INK = "#0f1024";
const GOLD = { shine: "#fff0a8", pale: "#ffe27a", face: "#ffc62e", deep: "#ffb21e", orange: "#ef961f" };
const WOOD = { light: "#ab5236", mid: "#9c4833", side: "#8a3a33", shade: "#742e31", seam: "#5a2130", beam: "#cb6832", glow: "#f29a3f" };
const LINING = { dark: "#541827", red: "#a5282f", floor: "#6d2029", deep: "#3a1020" };
const GRASS = { light: "#87bc3a", mid: "#549a35", dark: "#2c7238", deep: "#17303c" };

/** A way in for the test that counts how often a shape is asked about a cell. */
type Watch = (inside: Inside) => Inside;

/** Paints shapes onto a canvas of cells whose picture starts at `left`, `top`. */
function brush(context: CanvasRenderingContext2D, left: number, top: number, watch: Watch) {
  const { width, height } = context.canvas;
  return (area: Inside, color: Color, ink: string | false = INK) => {
    const inside = watch(area);
    const [unitX, unitY] = [(x: number) => (x - left + 0.5) * UNIT, (y: number) => (y - top + 0.5) * UNIT];
    // Each cell is asked about once, with an empty edge around them all.
    const row = width + 2;
    const covered = new Uint8Array(row * (height + 2));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (inside(unitX(x), unitY(y))) covered[(y + 1) * row + x + 1] = 1;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const cell = (y + 1) * row + x + 1;
        if (covered[cell]) context.fillStyle = typeof color === "string" ? color : color(unitX(x), unitY(y));
        else if (ink && (covered[cell - 1] || covered[cell + 1] || covered[cell - row] || covered[cell + row])) context.fillStyle = ink;
        else continue;
        context.fillRect(x, y, 1, 1);
      }
  };
}
type Brush = ReturnType<typeof brush>;

/** The shape between these corners: x, y, x, y and so on. */
function shape(...corners: number[]): Inside {
  const [xs, ys] = [corners.filter((_, i) => i % 2 === 0), corners.filter((_, i) => i % 2)];
  const around = box(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  return (x, y) => {
    if (!around(x, y)) return false; // most cells, and quick to tell
    let inside = false;
    for (let i = 0, j = corners.length - 2; i < corners.length; j = i, i += 2) {
      const [ax, ay, bx, by] = [corners[i], corners[i + 1], corners[j], corners[j + 1]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  };
}
const box = (x: number, y: number, width: number, height: number): Inside => (a, b) => a >= x && a < x + width && b >= y && b < y + height;
/** A line from one point to the other, `thick` from its upper edge to its lower one. */
const line = (x: number, y: number, toX: number, toY: number, thick = UNIT) => shape(x, y, toX, toY, toX, toY + thick, x, y + thick);

// The box is built from three edges, so that its opening and the lid are true parallelograms: along the front, from the
// back to the front, and up the open lid.
type Vector = [number, number];
const ALONG: Vector = [440, -54];
const FORWARD: Vector = [165, 79];
const OPEN: Vector = [66, -250];
const HINGE: Vector = [180, 426]; // the back left corner of the opening
const DEPTH = 40; // down to the floor
/** The four-sided part of a plane between two points, each given as how far it lies along the plane's two edges. */
function plane([x, y]: Vector, across: Vector, up: Vector) {
  const at = (a: number, b: number) => [x + a * across[0] + b * up[0], y + a * across[1] + b * up[1]];
  const corners = (...points: Vector[]) => shape(...points.flatMap(([a, b]) => at(a, b)));
  return { corners, part: (a: number, b: number, toA: number, toB: number) => corners([a, b], [toA, b], [toA, toB], [a, toB]) };
}

function drawLid(paint: Brush) {
  // The end, with its panel.
  paint(shape(200, 100, 160, 110, 130, 135, 108, 185, 88, 240, 80, 275, 88, 325, 104, 372, 128, 405, 142, 419, 166, 419, 190, 345, 210, 270, 230, 200, 236, 165, 225, 130), WOOD.beam);
  paint(shape(166, 148, 150, 170, 134, 205, 120, 262, 120, 305, 132, 345, 147, 378, 158, 330, 178, 255, 196, 195, 182, 165), "#803431");
  // The inside: dark at the top, red where the light falls, and the far end.
  const inside = plane(HINGE, ALONG, OPEN);
  paint(inside.part(0, 0, 1, 1), LINING.dark);
  paint(inside.corners([0, 0], [0, 0.12], [0.1, 0.32], [0.26, 0.5], [0.5, 0.65], [0.86, 0.78], [0.86, 0]), LINING.red, false);
  paint(inside.part(0.86, 0, 0.882, 1), INK, false);
  paint(inside.part(1, 0, 1.045, 1), WOOD.beam);
  // The planks and the lip, seen from the outside: they rise from the edge of the lid and curve away.
  const lip = plane([246, 176], ALONG, [0, -30]);
  const planks = plane([246, 146], ALONG, [-44, -48]);
  paint(planks.part(0, 0, 1.045, 1), WOOD.light);
  paint(planks.part(0, 0, 1.045, 0.3), WOOD.seam, false);
  paint(planks.part(0, 0.55, 1.045, 0.7), WOOD.seam, false);
  paint(lip.part(0, 0, 1.045, 1), WOOD.beam);
  paint(lip.part(0, 0.7, 1.045, 1), WOOD.glow, false);
  // The bright edge of the end.
  paint(shape(222, 160, 234, 160, 234, 190, 222, 225, 206, 285, 191, 335, 176, 395, 166, 419, 153, 419, 172, 350, 193, 285, 212, 220), "#f3a029", false);
  // The two clasps.
  paint(shape(172, 108, 205, 100, 234, 96, 262, 120, 288, 143, 288, 168, 240, 176, 214, 162, 200, 132), GOLD.face);
  paint(shape(172, 108, 190, 104, 216, 132, 232, 150, 288, 143, 288, 151, 230, 163, 214, 158, 198, 132), GOLD.shine, false);
  paint(shape(232, 162, 288, 151, 288, 168, 240, 176, 232, 176), GOLD.deep, false);
  paint(box(221, 122, 16, 15), WOOD.side, false);
  paint(planks.part(0.93, 0, 1.055, 1.05), GOLD.face);
  paint(lip.part(0.93, 0, 1.055, 1), (_, y) => (y < 105 ? GOLD.shine : GOLD.deep));
  paint(planks.part(0.98, 0.4, 1.015, 0.7), WOOD.side, false);
}

/** The opening, which shows more and more as the coins go: the back wall, the right wall and the floor. */
function drawInside(paint: Brush) {
  const opening = plane(HINGE, ALONG, FORWARD);
  const [x, y] = HINGE;
  const hole = opening.part(0, 0, 1, 1);
  const within = (part: Inside): Inside => (a, b) => hole(a, b) && part(a, b);
  paint(hole, LINING.floor);
  paint(within(plane([x, y + DEPTH], ALONG, FORWARD).part(0, 0, 1, 0.22)), "#561926", false); // the wall's shadow
  paint(within(plane(HINGE, ALONG, [0, DEPTH]).part(0, 0, 1, 1)), LINING.dark, false);
  paint(within(plane([x + ALONG[0], y + ALONG[1]], FORWARD, [0, DEPTH]).part(0, 0, 1, 1)), LINING.deep, false);
  // The rim at the back and on the right.
  paint(plane([x, y - 5], ALONG, [0, 11]).part(0, 0, 1.02, 1), "#c9673a");
  paint(plane([x + ALONG[0], y + ALONG[1] - 5], FORWARD, [0, 14]).part(0, 0, 1, 1), WOOD.glow);
}

function drawFront(paint: Brush) {
  // Silhouettes first, so that the seams between the parts are ink.
  paint(shape(157, 436, 345, 508, 345, 745, 185, 692, 165, 640), WOOD.shade);
  paint(shape(345, 508, 812, 462, 812, 672, 680, 698, 540, 722, 400, 740, 345, 745), WOOD.mid);
  // The left side.
  paint(shape(192, 450, 312, 508, 312, 566, 192, 503), WOOD.side, false);
  paint(line(192, 450, 312, 508, 9), WOOD.shade, false);
  paint(line(186, 498, 312, 562, 10), INK, false);
  for (const y of [544, 596, 650]) paint(line(192, y, 312, y + 46, 8), WOOD.seam, false);
  paint(shape(157, 510, 186, 520, 186, 640, 157, 620), "#a64d36");
  paint(shape(157, 433, 192, 441, 192, 509, 157, 495), "#ec8d22");
  paint(box(165, 463, 9, 20), WOOD.shade, false);
  // The front.
  paint(shape(396, 514, 760, 470, 760, 516, 396, 562), WOOD.light, false);
  paint(line(396, 512, 760, 472, 9), "#7a3032", false);
  paint(line(396, 558, 760, 514, 10), INK, false);
  paint(line(396, 568, 760, 524, 8), "#7a3032", false);
  for (const y of [604, 654]) paint(line(384, y, 764, y - 50, 8), WOOD.seam, false);
  paint(shape(384, 708, 690, 662, 690, 672, 384, 720), INK, false);
  paint(shape(396, 718, 690, 672, 690, 696, 540, 720, 396, 740), WOOD.beam, false);
  paint(line(396, 717, 690, 671, 8), WOOD.glow, false);
  // The rim.
  paint(shape(157, 432, 180, 426, 345, 505, 785, 451, 785, 466, 345, 520, 165, 438), "#ffbd37");
  paint(line(157, 432, 190, 446, 8), GOLD.shine, false);
  // The corner nearest to us.
  paint(shape(318, 580, 380, 580, 380, 695, 318, 695), (x) => (x < 341 ? "#8f3f33" : x < 350 ? WOOD.glow : WOOD.beam));
  paint(shape(311, 508, 342, 524, 399, 516, 399, 576, 388, 584, 342, 584, 311, 573), (x, y) => clasp(x, y, 508));
  paint(box(320, 543, 9, 14), WOOD.side, false);
  paint(box(360, 547, 18, 17), WOOD.shade, false);
  paint(box(368, 547, 8, 8), WOOD.beam, false);
  paint(shape(311, 684, 342, 693, 399, 690, 399, 736, 380, 746, 330, 746, 311, 728), (x, y) => clasp(x, y, 676));
  paint(box(320, 705, 9, 15), WOOD.shade, false);
  paint(box(360, 711, 18, 17), WOOD.shade, false);
  paint(box(368, 711, 8, 8), WOOD.beam, false);
  // The right corner.
  paint(box(770, 530, 32, 110), WOOD.beam);
  paint(shape(757, 468, 812, 459, 812, 524, 757, 526), (x, y) => (y < 482 - (x - 757) * 0.15 ? GOLD.shine : GOLD.deep));
  paint(box(780, 486, 15, 20), "#71282b", false);
  paint(shape(760, 645, 805, 636, 805, 676, 760, 676), (x, y) => (y < 648 ? GOLD.pale : GOLD.deep));
  paint(box(781, 655, 12, 10), WOOD.mid, false);
  // The lock.
  paint(shape(532, 507, 631, 496, 631, 556, 622, 576, 606, 591, 556, 591, 532, 574), (x, y) => (x < 542 ? GOLD.shine : y < 517 - (x - 532) * 0.11 ? GOLD.shine : GOLD.deep));
  for (const [x, y, width, height] of [[558, 526, 38, 21], [566, 518, 22, 55]]) paint(box(x, y, width, height), INK, false);
}

/** The corner's two faces, with light on the edge between them and along the top. */
function clasp(x: number, y: number, top: number) {
  const edge = x < 342 ? top + 8 + (x - 311) * 0.5 : top + 23 - (x - 342) * 0.13;
  if (y < edge || (x >= 338 && x < 347)) return GOLD.shine;
  return x < 342 ? GOLD.orange : GOLD.deep;
}

/** A blade of grass from its root to its tip, bent through the middle point. Darker towards the ground at `ground`. */
function blade(paint: Brush, ground: number, thick: number, ...[x, y, midX, midY, tipX, tipY]: number[]) {
  const steps = Array.from({ length: 41 }, (_, i) => {
    const t = i / 40;
    return [(1 - t) ** 2 * x + 2 * t * (1 - t) * midX + t * t * tipX, (1 - t) ** 2 * y + 2 * t * (1 - t) * midY + t * t * tipY, (thick / 2) * (1 - t ** 2 * 0.6)];
  });
  const [low, high, top] = [Math.min(x, midX, tipX) - thick, Math.max(x, midX, tipX) + thick, Math.min(midY, tipY) - thick];
  const inside: Inside = (a, b) => a > low && a < high && b > top && b < ground && steps.some(([sx, sy, half]) => (a - sx) ** 2 + (b - sy) ** 2 <= half ** 2);
  paint(inside, (_, b) => (b > ground - thick * 0.4 ? GRASS.dark : b > ground - thick * 1.4 ? GRASS.mid : GRASS.light), GRASS.deep);
}

function drawGrass(paint: Brush) {
  // Left of the chest.
  blade(paint, 720, 44, 135, 730, 150, 540, 62, 458);
  blade(paint, 720, 37, 112, 730, 115, 590, 52, 550);
  blade(paint, 720, 33, 88, 725, 90, 610, 26, 594);
  blade(paint, 720, 39, 165, 730, 160, 600, 226, 570);
  blade(paint, 720, 37, 112, 730, 95, 650, 14, 664);
  blade(paint, 720, 37, 190, 730, 180, 660, 240, 644);
  blade(paint, 720, 28, 100, 728, 95, 698, 52, 696);
  // Right of it.
  blade(paint, 696, 39, 836, 706, 832, 560, 876, 446);
  blade(paint, 696, 39, 862, 706, 860, 570, 934, 496);
  blade(paint, 696, 35, 888, 706, 890, 630, 950, 594);
  blade(paint, 696, 33, 912, 706, 915, 655, 970, 648);
  // In front of it.
  blade(paint, 772, 30, 262, 782, 262, 730, 220, 698);
  blade(paint, 772, 30, 258, 782, 262, 720, 288, 698);
  blade(paint, 772, 24, 224, 780, 230, 750, 206, 732);
  blade(paint, 772, 24, 290, 782, 288, 748, 318, 742);
  blade(paint, 772, 30, 448, 782, 448, 730, 412, 706);
  blade(paint, 772, 33, 470, 782, 462, 710, 492, 658);
  blade(paint, 772, 28, 490, 782, 490, 725, 530, 714);
  blade(paint, 772, 24, 425, 782, 420, 756, 392, 750);
  blade(paint, 734, 30, 726, 744, 722, 690, 684, 668);
  blade(paint, 734, 33, 742, 744, 734, 690, 746, 642);
  blade(paint, 734, 26, 760, 744, 755, 696, 790, 686);
  // Loose leaves.
  paint(shape(163, 734, 174, 734, 184, 742, 184, 756, 173, 756, 163, 746), GRASS.light, false);
  paint(shape(625, 730, 644, 730, 652, 738, 652, 756, 637, 756, 625, 746), GRASS.light, false);
  paint(shape(662, 730, 680, 730, 680, 738, 670, 756, 658, 756, 658, 738), GRASS.light, false);
  paint(shape(800, 702, 815, 702, 815, 712, 804, 732, 791, 732, 791, 711), GRASS.light, false);
  paint(shape(833, 706, 848, 706, 848, 714, 825, 737, 814, 737, 814, 720), GRASS.light, false);
}

function drawSparkles(paint: Brush) {
  for (const [x, y, size] of [[776, 55, 6], [866, 118, 4], [786, 187, 3]]) {
    const cells = (a: number, b: number) => [Math.abs(Math.round((a - x) / UNIT)), Math.abs(Math.round((b - y) / UNIT))].sort((p, q) => q - p);
    const wide = size > 5 ? 2 : 1;
    paint((a, b) => {
      const [far, near] = cells(a, b);
      return (near === 0 && far <= size) || (near <= wide && far + near <= wide + 2);
    }, (a, b) => {
      const [far, near] = cells(a, b);
      return near + far <= wide + 1 && (near === 0 || size > 5) ? "#fff3bd" : GOLD.deep;
    }, false);
  }
}

/** A coin lies flat, or it is turned: `turn` tips it over and `roll` turns it like a wheel, both in turns. */
export type Pose = { turn: number; roll: number };
export const FLAT: Pose = { turn: 0, roll: 0 };
const RADIUS = 7.85; // cells
const THICK = 4;
const STEP = THICK + 1; // from one coin in a stack to the next, with the ink between them
const FLAT_TIP = Math.acos(0.42); // how far from facing us a coin lies on the ground, as we look down on it

/** One coin with its middle at `x`, `y`, in whole cells. */
export function drawCoin(context: CanvasRenderingContext2D, x: number, y: number, { turn, roll }: Pose) {
  const tip = FLAT_TIP + turn * Math.PI * 2;
  const facing = Math.max(Math.abs(Math.cos(tip)), 0.02);
  const lift = Math.sin(tip) * Math.sign(Math.cos(tip) || 1); // the face we can see is up when positive, else down
  const reach = (THICK / 2) * lift;
  const [cos, sin] = [Math.cos(roll * Math.PI * 2), Math.sin(roll * Math.PI * 2)];

  const color = (cellX: number, cellY: number): string | undefined => {
    const [dx, dy] = [cellX + 0.5, cellY + 0.5];
    const across = dx * cos + dy * sin;
    const up = dx * sin - dy * cos;
    if (Math.abs(across) > RADIUS) return;
    const half = facing * Math.sqrt(RADIUS ** 2 - across ** 2);
    if (Math.abs(up - reach) <= half) {
      const deep = (up - reach) / facing;
      const out = Math.hypot(across, deep) / RADIUS;
      if (out > 0.78) return deep < -1 ? GOLD.shine : GOLD.pale;
      return Math.abs(across + 0.2) < 2 && Math.abs(deep) < 2.6 ? GOLD.shine : out > 0.66 && deep > 0 ? GOLD.deep : GOLD.face;
    }
    if (Math.abs(up) > Math.abs(reach) + half + 0.01) return;
    const around = across / RADIUS;
    return around > 0.42 ? "#dd7208" : around > -0.1 ? "#f39608" : around > -0.42 ? "#ffb21e" : "#ef9208";
  };

  for (let b = -11; b <= 10; b++)
    for (let a = -11; a <= 10; a++) {
      const fill = color(a, b) ?? (color(a + 1, b) || color(a - 1, b) || color(a, b + 1) || color(a, b - 1) ? INK : undefined);
      if (!fill) continue;
      context.fillStyle = fill;
      context.fillRect(x + a, y + b, 1, 1);
    }
}

export type Spot = { x: number; y: number };
/** `stack` counts from the back. `fullness` is how full its stack still is with this coin on top. */
type Coin = Spot & { pose: Pose; stack: number; fullness: number };

/** The stacks in the chest, the back ones first: the middle of the top coin, and how many coins there are. */
const STACKS = [
  [462, 269, 6],
  [382, 335, 4],
  [542, 327, 4],
  [305, 405, 2],
  [462, 394, 3],
  [608, 397, 2],
  [382, 459, 1],
  [532, 453, 2],
];
const LEANING: Coin = { ...cell(735, 405), pose: { turn: -0.03, roll: -0.125 }, stack: STACKS.length, fullness: 0.7 };

function cell(x: number, y: number): Spot {
  return { x: Math.round(x / UNIT), y: Math.round(y / UNIT) + DROP };
}

/** Every coin in the full chest, in the order they fly out. Every stack goes down at the same rate, so the pile keeps its form as it sinks. */
export const PILE: Coin[] = [
  ...STACKS.flatMap(([x, y, count], stack) =>
    Array.from({ length: count }, (_, under): Coin => {
      const top = cell(x, y);
      const aside = under ? [1, -1, 0, 1, -1][(under + top.x) % 5] : 0; // stacked by hand
      return { x: top.x + aside, y: top.y + under * STEP, pose: FLAT, stack, fullness: (count - under - 0.5) / count };
    }),
  ),
  LEANING,
].sort((a, b) => b.fullness - a.fullness);

const canvasOf = (width: number, height: number) => Object.assign(document.createElement("canvas"), { width, height }).getContext("2d")!;

/** Draws the chest with coins on it and in the air. It keeps what never changes, so a frame costs a few copies. */
export function chestPainter(watch: Watch = (inside) => inside) {
  const layer = (...draws: ((paint: Brush) => void)[]) => {
    const context = canvasOf(CHEST.width, CHEST.height);
    const paint = brush(context, 0, DROP, watch);
    draws.forEach((draw) => draw(paint));
    return context.canvas;
  };
  const behind = layer(drawLid, drawInside);
  const front = layer(drawFront);
  const around = layer(drawGrass, drawSparkles);
  const chest = canvasOf(CHEST.width, CHEST.height);
  let filled = -1;

  /** The chest with the last `left` coins of the pile. */
  function fill(left: number) {
    if (left === filled) return;
    filled = left;
    chest.clearRect(0, 0, CHEST.width, CHEST.height);
    chest.drawImage(behind, 0, 0);
    const coins = left ? PILE.slice(-left) : [];
    for (const coin of coins.filter((one) => one !== LEANING).sort((a, b) => a.stack - b.stack || a.fullness - b.fullness)) drawCoin(chest, coin.x, coin.y, coin.pose);
    chest.drawImage(front, 0, 0);
    if (coins.includes(LEANING)) drawCoin(chest, LEANING.x, LEANING.y, LEANING.pose);
    chest.drawImage(around, 0, 0);
  }

  return (context: CanvasRenderingContext2D, left: number, coins: (Spot & { pose: Pose })[]) => {
    fill(left);
    context.clearRect(0, 0, CANVAS.width, CANVAS.height);
    context.drawImage(chest.canvas, ROOM.side, ROOM.top);
    for (const { x, y, pose } of coins) drawCoin(context, Math.round(x) + ROOM.side, Math.round(y) + ROOM.top, pose);
  };
}

const PULL = 950; // cells per second per second
const BOUNCE = 0.32; // how much of its speed a coin keeps when it hits the ground

/** Where a coin is `time` seconds after it left `from`: up by `rise` cells, over, down to the ground at `to`, and one small bounce. Undefined once it lies there. */
export function flight(from: Spot & { pose: Pose }, to: Spot, rise: number, time: number): (Spot & { pose: Pose }) | undefined {
  const up = Math.sqrt(2 * PULL * rise);
  const hit = Math.sqrt((2 * (to.y - from.y + rise)) / PULL); // from its highest point to the ground
  const air = up / PULL + hit;
  const hop = (2 * BOUNCE * PULL * hit) / PULL;
  const pace = (to.x - from.x) / (air + hop / 2);
  if (time >= air + hop) return;
  if (time >= air) {
    const since = time - air;
    return { x: from.x + pace * (air + since / 2), y: to.y - BOUNCE * PULL * hit * since + (PULL * since ** 2) / 2, pose: FLAT };
  }
  const gone = time / air;
  // Two turns in the air, in steps that read as frames of a sprite. It lands flat.
  const steps = Math.round(gone * 24) / 24;
  return { x: from.x + pace * time, y: from.y - up * time + (PULL * time ** 2) / 2, pose: { turn: from.pose.turn * (1 - steps) + steps * 2, roll: from.pose.roll * (1 - steps) } };
}
