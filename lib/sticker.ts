/** The pixels within `width` of a solid one, in a square with `width` more room on every side. From 2 up its corners come out stepped. */
export function grow(solid: (x: number, y: number) => boolean, size: number, width: number): boolean[] {
  const wide = size + 2 * width;
  const reach = Array.from({ length: 2 * width + 1 }, (_, i) => i - width);
  const near = reach.flatMap((dx) => reach.map((dy) => [dx, dy])).filter(([dx, dy]) => dx * dx + dy * dy <= (width + 0.5) ** 2);
  return Array.from({ length: wide * wide }, (_, i) =>
    near.some(([dx, dy]) => {
      const [x, y] = [(i % wide) - width + dx, Math.floor(i / wide) - width + dy];
      return x >= 0 && y >= 0 && x < size && y < size && solid(x, y);
    }),
  );
}
