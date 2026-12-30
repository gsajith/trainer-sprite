// The machine's small pictures as text, one # for each pixel. They take the color of the text beside them.
const ICONS = {
  save: ["....###....", "....###....", "....###....", "....###....", "....###....", "..#######..", "...#####...", "....###....", "#....#....#", "#.........#", "###########"],
  share: [".....#.....", "....###....", "...#####...", "..#######..", "....###....", "....###....", "....###....", "#.........#", "#.........#", "#.........#", "###########"],
  flip: ["....#.#.#....", "...##...##...", "..###.#.###..", ".####...####.", "#####.#.#####", ".####...####.", "..###.#.###..", "...##...##...", "....#.#.#...."],
  left: [".....##.", "....###.", "...###..", "..###...", "..###...", "...###..", "....###.", ".....##."],
  right: [".##.....", ".###....", "..###...", "...###..", "...###..", "..###...", ".###....", ".##....."],
};

export function Icon({ name, className }: { name: keyof typeof ICONS; className: string }) {
  const rows = ICONS[name];
  return (
    <svg viewBox={`0 0 ${rows[0].length} ${rows.length}`} shapeRendering="crispEdges" fill="currentColor" aria-hidden="true" className={className}>
      {rows.flatMap((row, y) => [...row].map((dot, x) => (dot === "#" ? <rect key={`${x} ${y}`} x={x} y={y} width="1" height="1" /> : null)))}
    </svg>
  );
}
