import { both, type Palette } from "@/lib/palette";

// Small pictures as text, one letter for each pixel. A letter is a color of the palette, a dot is empty.
const LETTERS: Record<string, keyof Palette> = { n: "line", s: "soft", p: "paper", f: "fold", w: "cloud", d: "leafDark", l: "leafLight", y: "sand", o: "sandDark", c: "coral", h: "coralLight", g: "coin" };

const ART = {
  sign: [
    ".nnnnnnnnnnnnnnnnnnnnnnnnnnn.",
    "nyyyyyyyyyyyyyyyyyyyyyyyyyyyn",
    "nyyyyyyyyyyyyyyyyyyyyyyyyyyon",
    "nyyynyyynyyynnnyyynyyynyyyyon",
    "nyyynyyynyynyyynyynyyynyyyyon",
    "nyyynyyynyynyyynyynyyynyyyyon",
    "nyyyynynyyynyyynyynyyynyyyyon",
    "nyyyyynyyyynyyynyynyyynyyyyon",
    "nyyyyynyyyynyyynyynyyynyyyyon",
    "nyyyyynyyyyynnnyyyynnnyyyyyon",
    "nyyyyyyyyyyyyyyyyyyyyyyyyyyon",
    "nooooooooooooooooooooooooooon",
    ".nnnnnnnnnnnnnnnnnnnnnnnnnnn.",
    "...........nyyoon............",
    "...........nyyoon............",
    "...........nyyoon............",
    "...........nyyoon............",
    "...........nyyoon............",
    "...........nyyoon............",
    "...........nyyoon............",
    "...........nyyoon............",
    "...........nyyoon............",
    ".......d...nyyoon..d.........",
    "......ld.d.nyyoon.dl.d.......",
    "......dlddldyyoodldddd.......",
    ".......dddddddddddddd........",
  ],
  down: ["nnnnnnnnn", "nccccccwn", ".nccccwn.", "..ncccn..", "...ncn...", "....n...."],
  alert: [
    ".....nnnnn...",
    "....ncccccn..",
    "...ncchhcccn.",
    "...nchhccccnn",
    "...nchhccccnn",
    "...nchhccccnn",
    "...nchccccnnn",
    "..nchhccccnn.",
    "..nchccccnnn.",
    "..nchccccnn..",
    "..ncccccnnn..",
    "..ncccccnn...",
    ".ncccccnnn...",
    ".nccccnnn....",
    "..nnnnnn.....",
    "...nnnn......",
    ".............",
    "..nnnn.......",
    ".nccccn......",
    "nchhcccn.....",
    "nchccccnn....",
    "nccccccnn....",
    ".nccccnnn....",
    "..nnnnnn.....",
    "...nnnn......",
  ],
  // The same mark in yellow, for a warning.
  caution: [
    ".....nnnnn...",
    "....ngggggn..",
    "...ngggggggn.",
    "...ngggggggnn",
    "...ngggggggnn",
    "...ngggggggnn",
    "...nggggggnnn",
    "..ngggggggnn.",
    "..nggggggnnn.",
    "..nggggggnn..",
    "..ngggggnnn..",
    "..ngggggnn...",
    ".ngggggnnn...",
    ".nggggnnn....",
    "..nnnnnn.....",
    "...nnnn......",
    ".............",
    "..nnnn.......",
    ".nggggn......",
    "nggggggn.....",
    "nggggggnn....",
    "nggggggnn....",
    ".nggggnnn....",
    "..nnnnnn.....",
    "...nnnn......",
  ],
  camera: [
    ".....sssss.....",
    ".ss.s.....s....",
    "sssssssssssssss",
    "s.....sss.....s",
    "s....s...s..s.s",
    "s...s.....s...s",
    "s...s.....s...s",
    "s....s...s....s",
    "s.....sss.....s",
    "sssssssssssssss",
  ],
} satisfies Record<string, string[]>;

/** One picture, its pixels as large as all the others on the page. */
export function Art({ name }: { name: keyof typeof ART }) {
  const rows = ART[name];
  const [width, height] = [rows[0].length, rows.length];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} shapeRendering="crispEdges" aria-hidden="true" style={{ width: `calc(var(--px) * ${width})`, height: `calc(var(--px) * ${height})`, flex: "none" }}>
      {rows.flatMap((row, y) => [...row].map((letter, x) => (letter === "." ? null : <rect key={`${x} ${y}`} x={x} y={y} width="1" height="1" style={{ fill: both(LETTERS[letter]) }} />)))}
    </svg>
  );
}
