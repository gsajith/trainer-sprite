import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Either setting left on makes `next dev` write an AGENTS.md into every worktree. This repo's
  // agent instructions are in CLAUDE.md.
  agentRules: false,
  // For lib/posthog.ts. Vercel names the commit while it builds.
  env: { NEXT_PUBLIC_PAGE_VERSION: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "" },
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
      ],
    },
  ],
};

export default nextConfig;
