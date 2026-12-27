import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Either setting left on makes `next dev` write an AGENTS.md into every worktree. This repo's
  // agent instructions are in CLAUDE.md.
  agentRules: false,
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
