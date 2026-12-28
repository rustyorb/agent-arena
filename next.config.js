/** @type {import('next').NextConfig} */
const nextConfig = {
  // `next dev` otherwise writes its own AGENTS.md into the repo on every start
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false, // the badge covers the arena's controls
}

module.exports = nextConfig
