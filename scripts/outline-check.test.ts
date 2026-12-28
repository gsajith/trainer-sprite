import { expect, test } from "vitest";
import { counts, whiteBeside } from "./outline-check.ts";

test("the outline is measured for styles and for what draws it, not for other files", () => {
  for (const file of ["app/lineup/edge.module.css", "app/globals.css", "app/lineup/edge.tsx", "lib/sticker.ts", "public/examples/bob/sprite.png"]) expect(counts(file), file).toBe(true);
  for (const file of ["README.md", "app/page.tsx", "lib/credits.ts", "public/examples/bob/photo.jpg"]) expect(counts(file), file).toBe(false);
});

test("the white is counted on each side", () => {
  const colors = { ".": [0, 255, 0], w: [255, 255, 255], b: [0, 0, 0] };
  const rows = ["........", ".wwwwww.", ".wwbbw..", ".wwwww..", "..www...", "...w...."];
  const data = Uint8Array.from(rows.flatMap((row) => [...row].flatMap((one) => colors[one as keyof typeof colors])));
  expect(whiteBeside({ data, width: 8, height: 6 })).toEqual({ left: 2, right: 2, top: 1, bottom: 3 });
});
