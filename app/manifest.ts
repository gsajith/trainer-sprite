import type { MetadataRoute } from "next";

// The pictures are the booth mark, version 4, at whole-number multiples of its 16 by 16 grid, so its pixels stay square.
// A maskable one is a full square and keeps the booth inside the middle circle that every launcher shows (app/icons.test.ts).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SpriteBooth",
    background_color: "#1B1F4B",
    icons: [192, 512].flatMap((size) => [
      { src: `/icons/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose: "any" as const },
      { src: `/icons/maskable-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose: "maskable" as const },
    ]),
  };
}
