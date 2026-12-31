// The coin, drawn pixel by pixel at any angle, on a canvas of COIN pixels.

export const COIN = 32;
/** The angle it rests at, in turns: a little to the side, which shows that it is thick. */
export const REST = 0.035;

const MIDDLE = 15.5;
const RADIUS = 13; // gives flats of 8 pixels at the top, bottom and sides, so no point sticks out
const THICK = 5;
const COLORS = { ink: "#131a3a", rim: "#ffe98a", face: "#ffc928", ring: "#e09b00", letter: "#a86400", shine: "#fff8d6", ridge: "#c27c00", groove: "#8f5a00", back: "#f0b414" };
const LETTER = [
  "0011111100",
  "0111111110",
  "1111111111",
  "1111001111",
  "1110000111",
  "1110000000",
  "1110000000",
  "1110000111",
  "1111001111",
  "1111111111",
  "0111111110",
  "0011111100",
];

/** Whether the letter is on this pixel, counted from the coin's middle. */
const letter = (across: number, down: number) => LETTER[Math.floor(down + LETTER.length / 2)]?.[Math.floor(across + LETTER[0].length / 2)] === "1";

/** Where a coin is missing: its face from the front, flat, as the paths of a drawing of COIN pixels. `lines` are its rim and letter. */
export const MISSING = (() => {
  const paths = { face: "", lines: "" };
  for (let y = 0; y < COIN; y++)
    for (let x = 0; x < COIN; x++) {
      const [dx, dy] = [x - MIDDLE, y - MIDDLE];
      const out = Math.hypot(dx, dy) / RADIUS;
      if (out <= 1) paths[out > 0.84 || letter(dx, dy) ? "lines" : "face"] += `M${x} ${y}h1v1h-1z`;
    }
  return paths;
})();

/** `turn` goes from 0 to 1 for one full turn. The letter is on the front, and the back is blank. */
export function drawCoin(context: CanvasRenderingContext2D, turn: number) {
  const angle = turn * Math.PI * 2;
  const front = Math.cos(angle) >= 0;
  const wide = Math.max(RADIUS * Math.abs(Math.cos(angle)), 0.01);
  const side = (THICK * Math.sin(angle)) / 2;
  const near = front ? side : -side; // the face we can see sits on the near side

  const color = (x: number, y: number): string | undefined => {
    const [dx, dy] = [x - MIDDLE, y - MIDDLE];
    if ((dx - near) ** 2 / wide ** 2 + dy ** 2 / RADIUS ** 2 <= 1) {
      const across = ((dx - near) / wide) * RADIUS;
      const out = Math.hypot(across, dy) / RADIUS;
      if (out > 0.84) return across + dy < -9 ? COLORS.shine : COLORS.rim;
      if (front && out < 0.68 && letter(across, dy)) return COLORS.letter;
      if (Math.abs(across + dy + ((turn * 2) % 1) * 60 - 30) < 1.6) return COLORS.shine; // sweeps across as it turns
      return out > 0.68 ? COLORS.ring : front ? COLORS.face : COLORS.back;
    }
    // The edge: all that the face passes on its way to the far side.
    if (Math.abs(dy) > RADIUS) return;
    const half = wide * Math.sqrt(1 - dy ** 2 / RADIUS ** 2);
    if (Math.abs(dx) <= Math.abs(side) + half + (half > 1 || wide < 1 ? 0.5 : 0)) return dy < -RADIUS + 2.5 ? COLORS.rim : y % 2 ? COLORS.ridge : COLORS.groove;
  };

  context.clearRect(0, 0, COIN, COIN);
  for (let y = 0; y < COIN; y++)
    for (let x = 0; x < COIN; x++) {
      const beside = () => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => color(x + a, y + b));
      const fill = color(x, y) ?? (beside() ? COLORS.ink : undefined);
      if (!fill) continue;
      context.fillStyle = fill;
      context.fillRect(x, y, 1, 1);
    }
}
