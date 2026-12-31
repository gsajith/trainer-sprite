import { DotGothic16, Jersey_20, Pixelify_Sans, Silkscreen } from "next/font/google";

// The fonts to compare on /screens. The page loads this file only when it is open: imported at its top, the build puts the
// 94 KB of rules for these fonts in a style sheet of every page, and the recording of a visit that ends at once carries them (exit-size).
const pixelify = Pixelify_Sans({ subsets: ["latin"] });
const silkscreen = Silkscreen({ subsets: ["latin"], weight: "400" });
const dotGothic = DotGothic16({ subsets: ["latin"], weight: "400" });
const jersey = Jersey_20({ subsets: ["latin"], weight: "400" });
export const FONTS = { "Jersey 20": jersey.style.fontFamily, Pixelify: pixelify.style.fontFamily, Silkscreen: silkscreen.style.fontFamily, DotGothic: dotGothic.style.fontFamily };
