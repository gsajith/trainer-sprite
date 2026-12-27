import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Either setting left on makes `next dev` write an AGENTS.md into every worktree. This repo's
  // agent instructions are in CLAUDE.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
