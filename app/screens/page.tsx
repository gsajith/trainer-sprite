import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { examplePairs, screensOpen } from "@/lib/pairs";
import { Tuner } from "./tuner";

export const metadata: Metadata = { title: "Screens" };
export const viewport: Viewport = { viewportFit: "cover" };

const bricolage = Bricolage_Grotesque({ subsets: ["latin"] });
const figtree = Figtree({ subsets: ["latin"] });
const FONTS = { Bricolage: bricolage.style.fontFamily, Figtree: figtree.style.fontFamily, System: "system-ui, sans-serif" };

// On the dev server only. Every state of the site by its own link, with nothing sent to a model.
export default async function ScreensPage() {
  if (!screensOpen(await headers())) notFound();
  return <Tuner {...await examplePairs()} fonts={FONTS} />;
}
