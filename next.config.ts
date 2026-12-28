import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Either setting left on makes `next dev` write an AGENTS.md into every worktree. This repo's
  // agent instructions are in CLAUDE.md.
  agentRules: false,
  // The dev server answers scripts from localhost only. PHONE_HOST adds this computer's name on a private network.
  allowedDevOrigins: process.env.PHONE_HOST ? [process.env.PHONE_HOST] : undefined,
  devIndicators: process.env.PHONE_HOST ? false : undefined, // its badge covers the screens on a phone
  experimental: { agentUpgrade: false },
  // No page may be framed, so nobody can lay this site under their own and take its clicks.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        // For scripts/buy-pack.ts, which has to know that asking this server for a link emails nobody.
        ...(process.env.NODE_ENV === "development" && !process.env.RESEND_API_KEY ? [{ key: "X-Sign-In-Links", value: "printed" }] : []),
      ],
    },
  ],
};

export default nextConfig;
