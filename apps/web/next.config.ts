import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@biznex/shared', '@biznex/logger'],
  experimental: {
    agentUpgrade: 'security',
    cpus: Number(process.env.NEXT_BUILD_CPUS) || 2,
  },
};

export default nextConfig;
