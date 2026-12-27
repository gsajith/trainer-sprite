import type { Palette } from "@/lib/pixel";

// Small pictures as text, one letter for each pixel. A letter is a color of the palette, a dot is empty.
const LETTERS: Record<string, keyof Palette> = { n: "line", s: "soft", p: "paper", f: "fold", w: "cloud", g: "leaf", d: "leafDark", l: "leafLight", y: "sand", o: "sandDark", c: "coral", k: "coralDark", b: "skyHigh", a: "sky" };

export const ART = {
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
  coin: ["..nnnnn..", ".nyyyyyn.", "nywwyyyon", "nywyyoyon", "nyyyyoyon", "nyyyyoyon", "nyyoooyon", ".nyooon..", "..nnnnn.."],
  sun: ["....y....", ".y..y..y.", "..yyyyy..", "..ycccy..", "yyycccyyy", "..ycccy..", "..yyyyy..", ".y..y..y.", "....y...."],
  leaf: [".......d.", "....dddd.", "..ddgggd.", ".dggglgd.", ".dgglggd.", ".dglggd..", ".dgggdd..", "ddddd....", "d........"],
  drop: ["....b....", "...bab...", "...bab...", "..baaab..", ".baaaaab.", ".bawaaab.", ".bawwaab.", "..baaab..", "...bbb..."],
  heart: [".cc...cc.", "cccc.cccc", "cwccccccc", "cwccccccc", "ccccccck.", ".cccccck.", "..ccckk..", "...ckk...", "....k...."],
  spark: ["....w....", "....w....", "...www...", "..wwyww..", "wwwyyywww", "..wwyww..", "...www...", "....w....", "....w...."],
} satisfies Record<string, string[]>;

/** One picture, its pixels as large as all the others on the page. */
export function Art({ name, colors, className }: { name: keyof typeof ART; colors: Palette; className?: string }) {
  const rows = ART[name];
  const [width, height] = [rows[0].length, rows.length];
  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} shapeRendering="crispEdges" aria-hidden="true" style={{ width: `calc(var(--px) * ${width})`, height: `calc(var(--px) * ${height})`, flex: "none" }}>
      {rows.flatMap((row, y) => [...row].map((letter, x) => (letter === "." ? null : <rect key={`${x} ${y}`} x={x} y={y} width="1" height="1" fill={colors[LETTERS[letter]]} />)))}
    </svg>
  );
}
