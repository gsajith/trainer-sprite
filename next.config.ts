import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Either setting left on makes `next dev` write an AGENTS.md into every worktree. This repo's
  // agent instructions are in CLAUDE.md.
  agentRules: false,
  // The dev server answers scripts from localhost only. PHONE_HOST adds this computer's name on a private network.
  allowedDevOrigins: process.env.PHONE_HOST ? [process.env.PHONE_HOST] : undefined,
  devIndicators: process.env.PHONE_HOST ? false : undefined, // its badge covers the screens on a phone
  experimental: { agentUpgrade: false },
};

export default nextConfig;
