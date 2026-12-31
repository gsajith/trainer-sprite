import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import { Figtree, Jersey_20, Pixelify_Sans } from "next/font/google";
import { both, PALETTES } from "@/lib/palette";
import { Page } from "./over";
import "./globals.css";

const pixelFont = Pixelify_Sans({ subsets: ["latin"], variable: "--pixel-font" });
// The pixel fonts are for the LED sign, the logo and numbers. Every other label is Figtree, at 800.
const countFont = Jersey_20({ subsets: ["latin"], weight: "400", variable: "--count-font" });
const labelFont = Figtree({ subsets: ["latin"], variable: "--label-font" });

export const metadata: Metadata = {
  title: "SpriteBooth",
  // Shared links show app/opengraph-image.png, and need its address on the site's own domain.
  metadataBase: new URL("https://spritebooth.com"),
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

/** `policy` is the privacy page or the terms, over the page whose link led there. */
export default function RootLayout({ children, policy }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${pixelFont.variable} ${countFont.variable} ${labelFont.variable}`} style={{ "--sky": both("skyHigh"), "--lawn": both("leaf") } as CSSProperties}>
      <body>
        <Page>{children}</Page>
        {policy}
      </body>
    </html>
  );
}
