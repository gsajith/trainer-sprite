import type { Metadata, Viewport } from "next";
import { Pixelify_Sans } from "next/font/google";
import { PALETTES } from "@/lib/palette";
import "./globals.css";

const pixelFont = Pixelify_Sans({ subsets: ["latin"], variable: "--pixel-font" });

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
    <html lang="en" className={pixelFont.variable}>
      <body>{children}</body>
    </html>
  );
}
