import type { CSSProperties } from "react";

// The machine's small pictures as text, one # for each pixel. They take the color of the text beside them.
const ICONS = {
  flip: [".......#.......", ".......#.......", "##...........##", "###....#....###", "#.##...#...##.#", "#..##.....##..#", "#.##...#...##.#", "###....#....###", "##...........##", ".......#.......", ".......#......."],
  none: ["..#####..", ".#.....#.", "#.....#.#", "#....#..#", "#...#...#", "#..#....#", "#.#.....#", ".#.....#.", "..#####.."],
  shadow: ["########...", "#......#...", "#......#...", "#......####", "#......####", "#......####", "#......####", "###########", "...########", "...########", "...########"],
  tall: ["######", "#....#", "#....#", "#....#", "#....#", "#....#", "#....#", "######"],
  square: ["#######", "#.....#", "#.....#", "#.....#", "#.....#", "#.....#", "#######"],
  wide: ["##########", "#........#", "#........#", "#........#", "#........#", "##########"],
  photo: ["##########", "#........#", "#.##.....#", "#.##..#..#", "#....###.#", "#.#.####.#", "##########"],
  down: ["...###...", "...###...", "...###...", "...###...", "#########", ".#######.", "..#####..", "...###...", "....#....", ".........", "##.....##", "#########", "#########"],
  left: ["...##", "..###", ".###.", "###..", "###..", ".###.", "..###", "...##"],
  right: ["##...", "###..", ".###.", "..###", "..###", ".###.", "###..", "##..."],
};

export function Icon({ name, className }: { name: keyof typeof ICONS; className: string }) {
  const rows = ICONS[name];
  return (
    <svg viewBox={`0 0 ${rows[0].length} ${rows.length}`} shapeRendering="crispEdges" fill="currentColor" aria-hidden="true" className={className} style={{ "--rows": rows.length } as CSSProperties}>
      {rows.flatMap((row, y) => [...row].map((dot, x) => (dot === "#" ? <rect key={`${x} ${y}`} x={x} y={y} width="1" height="1" /> : null)))}
    </svg>
  );
}

/** On a key that closes or removes something. */
export const Cross = () => (
  <svg viewBox="0 0 7 7" shapeRendering="crispEdges" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M0 .5h2M5 .5h2M0 1.5h3M4 1.5h3M1 2.5h5M2 3.5h3M1 4.5h5M0 5.5h3M4 5.5h3M0 6.5h2M5 6.5h2" />
  </svg>
);
