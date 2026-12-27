import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "trainer-sprite",
  // The whole site stays out of search engines until launch.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
