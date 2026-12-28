import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import { Figtree, Jersey_20, Pixelify_Sans } from "next/font/google";
import { both, PALETTES } from "@/lib/palette";
import "./globals.css";

const pixelFont = Pixelify_Sans({ subsets: ["latin"], variable: "--pixel-font" });
// For the machine only: its count, and the small line under its main key.
const countFont = Jersey_20({ subsets: ["latin"], weight: "400", variable: "--count-font" });
const smallFont = Figtree({ subsets: ["latin"], weight: "700", variable: "--small-font" });

export const metadata: Metadata = {
  title: "SpriteBooth",
  // The whole site stays out of search engines until launch.
  robots: { index: false, follow: false },
};

// The sky goes on behind a phone's status bar.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: PALETTES.day.skyHigh },
    { media: "(prefers-color-scheme: dark)", color: PALETTES.night.skyHigh },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${pixelFont.variable} ${countFont.variable} ${smallFont.variable}`} style={{ "--sky": both("skyHigh"), "--lawn": both("leaf") } as CSSProperties}>
      <body>{children}</body>
    </html>
  );
}
