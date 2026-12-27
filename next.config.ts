import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Otherwise `next dev` writes an AGENTS.md into every worktree. CLAUDE.md is this repo's.
  agentRules: false,
};

export default nextConfig;
