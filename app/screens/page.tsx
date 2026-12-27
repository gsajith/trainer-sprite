import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, DotGothic16, Figtree, Jersey_20, Pixelify_Sans, Silkscreen } from "next/font/google";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { examplePairs, screensOpen } from "@/lib/pairs";
import { Tuner } from "./tuner";

export const metadata: Metadata = { title: "Screens" };
export const viewport: Viewport = { viewportFit: "cover" };

const bricolage = Bricolage_Grotesque({ subsets: ["latin"] });
const figtree = Figtree({ subsets: ["latin"] });
const pixelify = Pixelify_Sans({ subsets: ["latin"] });
const silkscreen = Silkscreen({ subsets: ["latin"], weight: "400" });
const dotGothic = DotGothic16({ subsets: ["latin"], weight: "400" });
const jersey = Jersey_20({ subsets: ["latin"], weight: "400" });
const FONTS = { Bricolage: bricolage.style.fontFamily, Figtree: figtree.style.fontFamily, System: "system-ui, sans-serif", "Jersey 20": jersey.style.fontFamily, Pixelify: pixelify.style.fontFamily, Silkscreen: silkscreen.style.fontFamily, DotGothic: dotGothic.style.fontFamily };

// On the dev server only. Every state of the site by its own link, with nothing sent to a model.
export default async function ScreensPage() {
  if (!screensOpen(await headers())) notFound();
  return <Tuner {...await examplePairs()} fonts={FONTS} />;
}
