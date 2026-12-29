import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['three'],
  // A self-contained server for the Docker image (see Dockerfile).
  output: 'standalone',
};

export default nextConfig;
